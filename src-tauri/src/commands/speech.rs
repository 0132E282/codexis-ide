use crate::credentials::CredentialStore;
use crate::speech::{self, Status, Synthesized};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::State;
use tokio::sync::watch;

#[derive(Default)]
pub struct SpeechRequests {
    active: Mutex<HashMap<String, watch::Sender<bool>>>,
}

impl SpeechRequests {
    fn begin(&self, request_id: &str) -> Result<watch::Receiver<bool>, &'static str> {
        if request_id.is_empty()
            || request_id.len() > 100
            || !request_id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        {
            return Err("speech.openai_response");
        }
        let (sender, receiver) = watch::channel(false);
        let mut active = self
            .active
            .lock()
            .map_err(|_| "speech.openai_unavailable")?;
        if active.contains_key(request_id) {
            return Err("speech.openai_response");
        }
        active.insert(request_id.to_string(), sender);
        Ok(receiver)
    }

    fn finish(&self, request_id: &str) {
        if let Ok(mut active) = self.active.lock() {
            active.remove(request_id);
        }
    }

    fn cancel(&self, request_id: &str) {
        if let Ok(active) = self.active.lock() {
            if let Some(sender) = active.get(request_id) {
                let _ = sender.send(true);
            }
        }
    }
}

/// Whether the local VieNeu-TTS server answers, and the voices it offers.
#[tauri::command]
pub async fn speech_status(base_url: String) -> Result<Status, String> {
    super::blocking("speech.unreachable", move || {
        speech::status(&base_url).map_err(|error| error.to_string())
    })
    .await
}

/// Speaks `text` with the local VieNeu-TTS server; the WAV comes back as base64.
#[tauri::command]
pub async fn speech_synthesize(
    base_url: String,
    voice: String,
    text: String,
    speed_percent: Option<u32>,
) -> Result<Synthesized, String> {
    super::blocking("speech.unreachable", move || {
        speech::synthesize(&base_url, &voice, &text, speed_percent)
            .map(|wav| Synthesized {
                wav_base64: speech::base64_encode(&wav),
            })
            .map_err(|error| error.to_string())
    })
    .await
}

/// Synthesizes speech directly with the OpenAI Realtime API; the key never leaves Rust.
#[tauri::command]
pub async fn speech_openai_synthesize(
    credentials: State<'_, CredentialStore>,
    requests: State<'_, SpeechRequests>,
    request_id: String,
    text: String,
    voice: String,
    speed_percent: u32,
) -> Result<Synthesized, String> {
    let key = credentials
        .openai_api_key()
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "speech.openai_key_missing".to_string())?;
    let mut cancelled = requests.begin(&request_id).map_err(str::to_string)?;
    let result = speech::synthesize_openai(&key, &text, &voice, speed_percent, &mut cancelled)
        .await
        .map(|wav| Synthesized {
            wav_base64: speech::base64_encode(&wav),
        })
        .map_err(|error| error.to_string());
    requests.finish(&request_id);
    result
}

#[tauri::command]
pub fn speech_openai_cancel(requests: State<'_, SpeechRequests>, request_id: String) {
    requests.cancel(&request_id);
}
