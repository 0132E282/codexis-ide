export function createVoiceControls({
    window,
    document,
    promptInput,
    microphoneButton,
    setStatus,
    isBusy,
}) {
    let recognition;
    let recognitionActive = false;

    function setupRecognition() {
        const SpeechRecognition =
            window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) return;

        recognition = new SpeechRecognition();
        recognition.lang = document.documentElement.lang || 'vi-VN';
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.addEventListener('result', (event) => {
            let transcript = '';
            for (
                let index = event.resultIndex;
                index < event.results.length;
                index += 1
            ) {
                transcript += event.results[index][0].transcript;
            }
            promptInput.value = `${promptInput.value}${promptInput.value ? ' ' : ''}${transcript}`;
        });
        recognition.addEventListener('error', (event) =>
            setStatus(`Nhận dạng giọng nói: ${event.error}`, true),
        );
        recognition.addEventListener('start', () => {
            recognitionActive = true;
            microphoneButton.classList.add('active');
            setStatus('Đang nghe…');
        });
        recognition.addEventListener('end', () => {
            recognitionActive = false;
            microphoneButton.classList.remove('active');
            if (!isBusy()) setStatus('');
        });
    }

    function toggleRecognition() {
        if (!recognition) setupRecognition();
        if (!recognition) return;
        try {
            if (recognitionActive) recognition.stop();
            else recognition.start();
        } catch (error) {
            setStatus(`Không mở được micro: ${error.message}`, true);
        }
    }

    function speak(text) {
        if (!text || !('speechSynthesis' in window)) return;
        window.speechSynthesis.cancel();
        const utterance = new window.SpeechSynthesisUtterance(text);
        utterance.lang = document.documentElement.lang || 'vi-VN';
        window.speechSynthesis.speak(utterance);
    }

    return { speak, toggleRecognition };
}
