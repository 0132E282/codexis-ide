# Thiết kế giọng đọc OpenAI trực tiếp

## 1. Mục tiêu và phạm vi

Thêm OpenAI làm engine đọc văn bản trong chat bằng API trực tiếp, không cần VieNeu server. Giữ nguyên hai lựa chọn hiện có: giọng hệ thống của WebView và VieNeu cục bộ. OpenAI chỉ tạo audio cho phần văn bản mà `use-speech-output` đã chọn để đọc; không thay đổi model chat, relay AI hay luồng microphone.

| ID  | Yêu cầu                                  | Ưu tiên | Tiêu chí chấp nhận                                                                                                                   | Thành phần                       |
| --- | ---------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| R1  | Có thể chọn OpenAI cạnh System và VieNeu | P0      | Engine được lưu trong settings; settings cũ tiếp tục mở với System hoặc giá trị hợp lệ hiện tại                                      | `ChatSettings`, settings speech  |
| R2  | Gọi OpenAI trực tiếp từ app              | P0      | Tauri backend mở kết nối WSS tới OpenAI Realtime; không gọi VieNeu hoặc REST TTS                                                     | Rust speech service              |
| R3  | API key không lộ ra UI hay log           | P0      | UI chỉ lưu key và nhận `set`/last-four; chỉ Rust đọc giá trị để xác thực kết nối                                                     | `CredentialStore`, Tauri command |
| R4  | Phát audio trong luồng chat hiện tại     | P0      | Audio được phát theo thứ tự từng mảnh; nút stop/đổi lượt dừng playback và request đang chạy                                          | `use-speech-output`, playback    |
| R5  | Có chọn giọng, tốc độ và preview         | P1      | Settings cung cấp danh sách voice OpenAI, tốc độ hiện có và preview dùng cùng backend                                                | `SpeechEngineSection`            |
| R6  | Báo lỗi có thể hiểu và thử lại           | P1      | Thiếu key, lỗi xác thực, mạng, timeout, response không hợp lệ và giới hạn nội dung có lỗi riêng; không giữ trạng thái Loading vô hạn | Rust errors + i18n + UI          |

Ngoài phạm vi: speech-to-text, clone giọng người dùng, lưu audio, batch synthesis, đổi chat provider, tự động tải model hay thay đổi UI theme.

## 2. Kiến trúc tổng thể

Giữ `src-tauri/src/speech.rs` làm biên service của speech, nhưng tách nhánh OpenAI khỏi client VieNeu hiện tại. `SpeechEngineSection` chỉ giữ cấu hình và gọi preview; `use-speech-output` tiếp tục quyết định đoạn nào được đọc và fallback về Web Speech API theo hành vi hiện tại. Tauri quản lý key và kết nối OpenAI; frontend không kết nối trực tiếp tới OpenAI.

```mermaid
sequenceDiagram
    participant UI as Speech settings / chat
    participant Hook as use-speech-output
    participant Cmd as Tauri speech command
    participant Cred as CredentialStore
    participant RT as OpenAI Realtime API
    UI->>Cmd: save key / preview or synthesize(text, voice, speed)
    Cmd->>Cred: read openai_api_key internally
    Cred-->>Cmd: key (Rust only)
    Cmd->>RT: WSS session.update + text item + response.create
    RT-->>Cmd: audio delta events + response completion
    Cmd-->>UI: bounded audio result / stream chunks, no key
    Hook->>UI: queue playback and stop/cancel lifecycle
```

**Đã xác nhận từ tài liệu OpenAI tại thời điểm thiết kế (2026-12-27):** REST `/v1/audio/speech` đang được đánh dấu deprecated và dự kiến ngừng ngày 2027-01-06; tài liệu cho tích hợp mới hướng tới Realtime API với `gpt-realtime-2.1-mini`. Realtime nhận input chỉ có text, trả audio; giọng tích hợp gồm `alloy`, `ash`, `ballad`, `coral`, `echo`, `sage`, `shimmer`, `verse`, `marin`, `cedar`. PCM đầu ra là 24 kHz. Thiết kế này không phụ thuộc endpoint REST TTS.

Chọn Realtime WebSocket thay vì REST TTS vì vòng đời REST TTS ngắn theo tài liệu hiện hành và yêu cầu là gọi OpenAI trực tiếp. Với một đoạn ngắn, mở một kết nối WSS cho mỗi synthesis request là phương án đơn giản, cô lập lỗi và cho phép huỷ request. Không giữ socket liên lượt ở giai đoạn đầu; chỉ cân nhắc reuse nếu đo được chi phí handshake/độ trễ và có cơ chế timeout/cleanup rõ.

## 3. Dữ liệu và hợp đồng API

### Cấu hình

- Mở rộng `voiceEngine` thành `'system' | 'vieneu' | 'openai'`; migration settings cũ mặc định về `'system'`, vẫn chấp nhận `'vieneu'`.
- Thêm `openaiVoice`, mặc định một voice OpenAI có trong danh sách được tài liệu công bố (đề xuất `alloy`); lưu voice id trong settings, không lưu key trong settings JSON/localStorage.
- Dùng `voiceRate` đang có (80–125 phần trăm), chuyển sang dạng số thực hệ số khi gửi Realtime. Xác thực theo giới hạn tốc độ Realtime chính thức ở thời điểm code; nếu cấu hình cũ vượt giới hạn provider, clamp hoặc trả lỗi có chủ đích thay vì để server từ chối mơ hồ.
- Dùng key name mới `openai_api_key` trong `CredentialStore`. Store hiện dùng SQLite owner-only, chỉ trả trạng thái và bốn ký tự cuối, và key không được đưa về React. **Không chỉ thêm key vào `NAMES` hiện tại**: `environment()` lấy mọi mục trong danh sách đó rồi đưa vào tiến trình CLI. Tách mục đích credential (CLI environment so với service nội bộ) hoặc thêm accessor có scope để speech chỉ đọc OpenAI key; giữ nguyên allowlist các biến được cấp cho CLI. Không cần schema migration nếu vẫn dùng bảng `credentials`.

### Lệnh Tauri dự kiến

- Tái sử dụng `credential_status/save/remove` cho `openai_api_key`; frontend `ide-credentials.ts` gửi key vào `credential_save`, sau đó chỉ nhận status đã lọc. Không thêm endpoint đọc key. Bên Rust, cấp key qua API nội bộ có scope cho OpenAI speech; không dùng `environment()` của CLI nếu chưa tách scope vì hàm này trả toàn bộ key được đăng ký.
- Thêm `speech_openai_synthesize(text, voice, speed_percent, request_id)` hoặc mở rộng lệnh speech bằng provider discriminator. Ưu tiên contract provider rõ ràng và không làm thay đổi hành vi VieNeu hiện tại; nếu mở rộng một lệnh chung, field provider phải là enum đóng và validate ở Rust.
- Trả audio dưới dạng WAV base64 để tương thích playback hiện có, hoặc streaming chunks nếu cần stop nhanh và giảm buffering. Bản đầu nên dùng WAV base64 có giới hạn tổng dung lượng, vì `ideSpeech.synthesize` và playback hiện dùng blob WAV. Tránh encode nhiều lần lớn trong frontend.
- Thêm lệnh huỷ theo `request_id` nếu backend synthesis chạy async; chỉ huỷ đúng request do app tạo. Nếu implementation dùng một blocking worker không thể huỷ socket, không được giả lập stop thành huỷ thành công; chọn async stream/registry để drop WebSocket khi request bị stop.
- Status cho OpenAI nên chỉ phản ánh key đã cấu hình và kiểm tra kết nối tùy chọn khi người dùng bấm Check; không phát sinh synthesis chỉ để xác nhận key.

### Giao thức Realtime

1. Backend xác thực text không rỗng và giới hạn chiều dài theo giới hạn hiện có của speech (500 ký tự) trước khi mở socket.
2. Mở `wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini` qua TLS; gửi `Authorization: Bearer <key>` ở header do Rust quản lý.
3. Gửi `session.update` với `output_modalities: ["audio"]`, `audio.output.format: { type: "audio/pcm", rate: 24000 }`, voice đã validate trong allowlist và chỉ dẫn trung tính: đọc đúng nội dung người dùng đưa, không thêm bình luận.
4. Gửi một `conversation.item.create` chứa input text, tiếp đến `response.create`.
5. Thu `response.output_audio.delta` theo thứ tự, giải mã base64, giới hạn tổng byte; kết thúc khi nhận response hoàn tất. Các event lỗi/response failed/close trước completion đều thành lỗi có cấu trúc. Không coi một WebSocket close bình thường trước đủ event là thành công.
6. Ghép PCM mono 24 kHz theo định dạng provider xác nhận, thêm WAV header hợp lệ ở Rust nếu API nội bộ trả WAV. Kiểm tra frame alignment và kích thước trước khi đóng header. Nếu format/metadata có thể đổi theo provider, coi là lỗi không tương thích thay vì phát audio hỏng.

## 4. UI và luồng sử dụng

Giữ nguyên pattern của `SpeechEngineSection`: nhóm chọn engine hiện có, Field, button outline, preview và tốc độ. Thêm nút OpenAI cùng hàng. Khi chọn OpenAI:

- Hiện trường API key dạng password, trạng thái “đã lưu/4 ký tự cuối”, nút lưu và xoá; sau khi lưu, xoá plaintext khỏi React state/input. Không show key ở settings summary, console hoặc event.
- Hiện selector voice với các id đã nêu, mô tả rằng request gửi text tới OpenAI và có thể tính phí theo tài khoản API. Không diễn đạt API key là một phần của gói ChatGPT.
- Dùng preview sẵn có nhưng gọi synthesis OpenAI; chặn double-click, disable trong lúc request và báo lỗi bằng key i18n. Khi preview kết thúc/hỏng, revoke object URL như VieNeu.
- Khi chat đang đọc, giữ queue tuần tự; không trộn audio delta giữa hai request. Stop/đóng chat/đổi engine phải tăng generation token, ngừng phát, huỷ request backend và thu hồi blob URL.
- Nếu OpenAI request lỗi, phát hiện theo chính sách hiện tại của hook: báo lý do rõ ràng; không âm thầm fallback sang engine khác nếu điều đó làm người dùng nghĩ audio đến từ OpenAI. Có thể cho Web Speech fallback sau lỗi network nếu UI báo đã fallback.

Mọi chữ UI, trạng thái và lỗi phải qua `t()` ở cả `src/lib/i18n/vi/` và `en/`. Dùng `Field`, `Button` và semantic tokens theo `docs/design/DESIGN.md`; không thêm component library hoặc đổi layout settings.

## 5. Tin cậy, bảo mật và độ tin cậy

- **Key:** Rust `CredentialStore` là nguồn chuẩn. Key chỉ đi từ password Field tới `credential_save`; không trả lại, không đưa vào settings, args process, event, exception detail, telemetry hay log. Không log request headers, payload đầy đủ hoặc server body thô. Trạng thái chỉ trả `set` và last-four theo contract hiện có.
- **TLS/network:** chỉ cho phép host OpenAI cố định qua `wss`; không nhận URL tùy ý từ UI. Bật TLS rustls roots cho `tokio-tungstenite` đang có trong Cargo; feature hiện tại chỉ có `handshake`, nên cần thêm feature `connect` và `rustls-tls-webpki-roots` sau khi đối chiếu Cargo docs chính thức của phiên bản đang lock. Từ chối redirect/proxy tùy ý nếu thư viện path cho phép cấu hình; dùng xác minh chứng chỉ mặc định.
- **Input/output:** chặn text rỗng, áp giới hạn 500 ký tự hiện có, voice allowlist, speed range và audio cap (mốc hiện tại 25 MiB). Giới hạn frame/event JSON, số event, thời gian tổng, handshake, idle và thời gian nhận audio để không giữ tài nguyên vô hạn.
- **Timeout/retry:** đặt connect/handshake timeout ngắn và synthesis deadline hữu hạn. Không retry tự động với 401/403, bad request, quota hay rate limit; retry network transient chỉ tối đa một lần nếu request chưa tạo response và retry semantics/cost được xác minh. Ưu tiên không retry synthesis đã gửi vì có thể tạo chi phí kép.
- **Stop:** frontend gửi cancel theo id; Rust registry liên kết id với task/socket. Hủy bằng đóng socket và drop task; dọn registry ở mọi đường kết thúc (success, provider error, timeout, cancellation, app shutdown). Race giữa completion/cancel phải chỉ kết thúc UI một lần.
- **Dữ liệu người dùng:** nội dung text gửi sang dịch vụ OpenAI là dữ liệu ra khỏi máy. Settings cần nêu rõ trước khi bật/chọn OpenAI; không lưu text/audio trong app ngoài history chat đang có, không gửi prompt ngoài đoạn text được đọc.
- **Lỗi:** map provider errors sang khóa nội bộ như `speech.openai_key_missing`, `speech.openai_auth`, `speech.openai_unavailable`, `speech.openai_timeout`, `speech.openai_response`, `speech.openai_too_large`, `speech.openai_cancelled`. Không trả body nhà cung cấp hoặc key vào UI. Quota/rate limit cần lỗi riêng hoặc nhóm “không khả dụng” có chỉ dẫn kiểm tra API account.

## 6. Rủi ro và câu hỏi mở

| Rủi ro                                                                             | Tác động                                                            | Hướng xử lý                                                                                                                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Realtime event schema hoặc voice availability thay đổi                             | Synthesis thất bại sau cập nhật provider                            | Validate event types/response completion và voice allowlist; ghi version/model tập trung, trả lỗi provider không tương thích; theo dõi tài liệu chính thức trước release |
| Realtime yêu cầu âm thanh 24 kHz PCM; WAV wrapping sai metadata gây nhiễu/phát lỗi | Audio không phát hoặc playback sai thời lượng                       | Kiểm tra byte alignment/sample rate/channel metadata; unit-test header và trường hợp chunk rỗng/truncated                                                                |
| Mỗi request mở socket mới                                                          | Có thêm handshake latency, đặc biệt khi queue tách thành nhiều mảnh | Đo trong thực tế trước khi tối ưu; giữ text chunking hiện có và chỉ bật prefetch nếu queue/cancel được giới hạn                                                          |
| Gửi nội dung chat lên OpenAI                                                       | Dữ liệu nhạy cảm được xử lý qua API bên ngoài                       | Cho người dùng chọn engine rõ ràng, nhắc về dữ liệu/chi phí, chỉ gửi đoạn cần đọc và không ghi payload vào log                                                           |
| API TTS/Realtime hoặc model có thể đổi trước mốc REST shutdown                     | Hướng dẫn có thể lỗi thời gần thời điểm rollout                     | Xác minh tài liệu chính thức ngay trước coding/release; không fallback sang REST TTS deprecated                                                                          |

Giả định hiện tại: người dùng muốn lựa chọn “OpenAI” trong engine đọc của chat và tự cung cấp OpenAI API key. UI cho phép lưu/xoá key mà không cần hỏi lại nếu người dùng đã bật lựa chọn; chưa có nhu cầu đổi endpoint/proxy.

## 7. Bàn giao

Thiết kế này được xây trên `src-tauri/src/speech.rs` (VieNeu loopback client), `src-tauri/src/credentials.rs` (SQLite credential store), `src-tauri/src/commands/speech.rs` (hai lệnh speech), `src/lib/ide-speech.ts`, `src/lib/ide-settings.ts`, `src/components/shell/settings-tabs/speech-engine-section.tsx` và `src/hooks/use-speech-output.ts`. Settings UI theo pattern hiện có trong `docs/design/DESIGN.md`; credential rules và network boundary trong `docs/system/architecture.md` cần được đồng bộ khi implementation hoàn tất. Chưa có implementation hay verification nào được chạy trong bước thiết kế này.
