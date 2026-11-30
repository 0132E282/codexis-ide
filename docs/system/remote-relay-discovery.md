# Discovery: Remote Relay và Multi-host

Ngày khảo sát: 2026-11-27. Trạng thái: discovery, chưa phải thiết kế giao thức
được duyệt hay kế hoạch triển khai. Phạm vi này theo P3 của
`docs/plans/product-design-overhaul-20261127/design.md`.

## Kết luận ngắn

Remote hiện tại là kết nối WebSocket tùy chọn trong LAN/VPN. Chưa có relay,
đăng ký host, danh tính thiết bị bền vững, thu hồi riêng từng thiết bị hay quyền
granular. Không thể biến kết nối `ws://` hiện tại thành truy cập Internet bằng
cách chỉ mở cổng hoặc thêm một endpoint relay.

Thiết kế Internet cần chốt trust boundary, pairing, xác thực thiết bị, scope
quyền, lifecycle và vận hành trước khi chọn kiến trúc. Trên cơ sở hiện có, đề
xuất tiếp tục giữ mọi hành động trên host; relay chỉ chuyển tiếp những thông
điệp đã được bảo vệ và có authorization rõ ràng. Mức độ relay có thể đọc nội
dung phiên cần là quyết định sản phẩm và bảo mật riêng.

## Hành vi hiện tại đã đối chiếu

Nguồn: `src-tauri/src/remote.rs`, `docs/system/architecture.md` mục 9.8–9.9 và
`src/components/shell/connect-phone-dialog.tsx`.

- Desktop mở listener trên `0.0.0.0` và cổng ngẫu nhiên; địa chỉ quảng bá được
  chọn từ interface mạng cục bộ. QR chứa host, port và token tạm.
- Transport là `ws://`, không có TLS. Điện thoại gửi token trong thông điệp
  `auth` đầu tiên; token có 16 byte ngẫu nhiên và hết hiệu lực khi server dừng.
- Sau xác thực, điện thoại chỉ gửi prompt; server chuyển prompt vào sự kiện
  `remote-send`. Chat events được chuyển ra ngoài, còn side chat bị lọc.
- Prompt có giới hạn 20.000 ký tự. Tối đa ba điện thoại đã xác thực cùng lúc.
  Server dừng sẽ đóng kết nối; hiện không có relay, multi-host hay app mobile.
- Chưa có danh tính thiết bị lâu dài, thu hồi một thiết bị, trả lời permission
  từ xa, điều khiển terminal hoặc review diff trên điện thoại.

## Tài sản và trust boundary

| Tài sản                                      | Hậu quả khi bị lộ hoặc bị sửa                                         |
| -------------------------------------------- | --------------------------------------------------------------------- |
| Source, tệp workspace và thông tin đường dẫn | Lộ mã nguồn, cấu hình hoặc dữ liệu cục bộ                             |
| Prompt, câu trả lời, tool activity           | Lộ nội dung bí mật và ngữ cảnh công việc                              |
| Quyền gửi prompt hoặc phản hồi permission    | Agent thực hiện hành động ngoài ý định chủ sở hữu                     |
| Pairing token, device credential và session  | Thiết bị lạ truy cập phiên hoặc duy trì quyền sau khi người dùng ngắt |
| Host identity và trạng thái online           | Ghép nhầm máy hoặc đánh lừa người dùng kết nối host giả               |

Ranh giới cần mô hình hóa: điện thoại ↔ mạng LAN/VPN; host ↔ relay; điện thoại
↔ relay; relay operator ↔ metadata/nội dung; desktop user ↔ quyền agent và
workspace. Relay có thể là dịch vụ vận chuyển không đáng tin, nhưng vẫn có thể
quan sát metadata như địa chỉ IP, thời gian, dung lượng và tần suất kết nối.

## Rủi ro đã thấy trong triển khai LAN

Trong `serve`, `has_room()` kiểm tra số điện thoại đã vào cổng trước khi spawn
handshake. Số này chỉ tăng sau khi token hợp lệ. Vì vậy nhiều socket chưa xác
thực có thể cùng được nhận khi chưa có điện thoại đã xác thực; mỗi socket có
timeout riêng nhưng không có hạn mức toàn cục cho pending handshake. Đây là
đường tiêu hao tài nguyên cần được xử lý trước khi mở rộng remote; discovery
này ghi nhận vấn đề, chưa thay đổi server LAN.

Hiện tại `ws://` cũng không mã hóa prompt hoặc event trên đường truyền. Giới hạn
LAN/VPN và token ngắn hạn làm thu hẹp phạm vi tiếp xúc, nhưng không bảo vệ khỏi
người quan sát được lưu lượng trên cùng mạng. Không quảng bá hành vi hiện tại
như một kết nối Internet an toàn.

## Yêu cầu bảo mật cho mọi phương án Internet

1. **Transport và danh tính:** WSS với xác minh danh tính server; chọn phiên bản
   TLS và profile theo chuẩn hiện hành, không chấp nhận downgrade không an toàn.
   TLS 1.3 hiện được quy định trong [RFC 9846](https://www.rfc-editor.org/info/rfc9846/).
2. **Pairing có xác nhận:** mã QR hoặc mã ghép đôi có thời hạn, dùng một lần,
   scope rõ, xác nhận tại desktop và không trở thành credential lâu dài. Token
   không nằm trong URL hoặc log.
3. **Device lifecycle:** tạo định danh thiết bị riêng sau pairing; xem danh sách,
   thu hồi tức thời, hết hạn, xoay credential và thu hồi tất cả khi tắt remote.
4. **Authorization theo hành động:** quyền gắn với host, workspace và session;
   kiểm tra lại từng message. Mặc định chỉ cho xem/gửi prompt; permission,
   terminal, tệp và review phải được quyết định riêng.
5. **Protocol chống lạm dụng:** schema allowlist, giới hạn tổng kích thước,
   tốc độ, số kết nối đã xác thực và chưa xác thực; timeout, ping/pong,
   backpressure, chống replay và ACK có trạng thái gửi rõ.
6. **WebSocket handshake:** xác định client nào là browser; nếu có browser thì
   kiểm tra `Origin` theo allowlist. Token không thay thế xác thực từng hành động.
7. **Privacy và vận hành:** log kết nối, kết quả authorization, rate-limit và
   lỗi protocol nhưng không log prompt, token, secret hoặc payload phiên.
   Xác định retention, abuse handling, sự cố, cập nhật và tắt dịch vụ.

OWASP khuyến nghị dùng WSS, allowlist `Origin`, giới hạn connection/message,
rate limit, kiểm tra authorization theo từng hành động và không đưa token/payload
nhạy cảm vào log ([WebSocket Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)).
RFC 6455 mô tả mô hình origin của WebSocket; TLS bảo vệ kênh nhưng thiết kế ứng
dụng vẫn phải quy định cách bắt tay và xác minh danh tính peer
([RFC 6455](https://www.rfc-editor.org/info/rfc6455/),
[RFC 9846](https://www.rfc-editor.org/info/rfc9846/)).

## Phương án cần so sánh

### A. Relay chuyển tiếp đầu-cuối

Host và điện thoại thiết lập mã hóa đầu-cuối; relay giữ ciphertext và thông tin
định tuyến tối thiểu. Giảm quyền đọc nội dung của relay nhưng yêu cầu thiết kế
key exchange, xác thực peer, rotation, versioning và khả năng debug an toàn.

### B. Relay kết thúc TLS và đọc nội dung

Dễ định tuyến, lọc và hỗ trợ hơn; đổi lại nhà vận hành relay nằm trong trust
boundary của prompt, event và có thể là quyền truy cập workspace. Cần xác thực
mạnh, lưu giữ tối thiểu, kiểm soát nội bộ và mô hình dữ liệu rõ.

### C. Kết nối trực tiếp qua Internet/port forwarding

Không cần relay dữ liệu nhưng tăng yêu cầu về endpoint exposure, TLS, host
discovery, NAT, địa chỉ thay đổi và bảo vệ router. Không nên xem pairing LAN
hiện tại là nền tảng đủ an toàn cho lựa chọn này.

Chưa chọn phương án nào. Cần prototype threat model và trải nghiệm pairing trước
khi chọn trade-off giữa privacy, độ tin cậy, độ phức tạp và vận hành.

## Câu hỏi phải chốt trước khi lập plan triển khai

- Relay có được phép thấy plaintext không? Nếu không, các tính năng moderation,
  search, support và troubleshooting hoạt động thế nào?
- Ai sở hữu tài khoản/device identity, và pairing cần xác nhận từ desktop ra sao?
- Scope quyền mặc định là host, workspace, session hay tổ hợp? Có cho phép trả lời
  permission từ điện thoại không?
- Relay đặt ở đâu, ai vận hành, dữ liệu nào được lưu, retention bao lâu và có
  vùng lưu trữ bắt buộc không?
- Host offline/ngủ, app thoát, đổi mạng hoặc thu hồi device thì session nào đóng,
  thông báo nào hiển thị và client reconnect ra sao?
- Mobile bắt đầu bằng web responsive/PWA hay native? Design hiện chỉ chốt
  prototype responsive, chưa chốt nền tảng phân phối.

## Đầu ra cần có trước khi triển khai relay

- Threat model được review: assets, actors, trust boundaries, abuse cases và
  mức rủi ro còn lại; xử lý riêng việc giới hạn pending handshakes trong server
  LAN hiện tại.
- Protocol spec cho pairing, identity, transport, authorization scopes, message
  schema/versioning, ACK, reconnect và revocation.
- Quyết định relay opaque hay terminating; cùng sơ đồ key lifecycle và những
  metadata relay được phép thấy.
- Runbook cho availability, rate limiting, abuse, monitoring, incident response,
  retention và tắt relay.
- Kế hoạch kiểm thử bảo mật gồm origin/CSWSH, replay, brute force, connection
  exhaustion, token theft, authorization bypass, disconnect/revoke và log leak.
- Plan triển khai riêng theo milestone; không gộp vào P0/P1 UI hoặc thay contract
  Tauri khi chưa có plan được duyệt.

## Giới hạn

Đây là discovery dựa trên mã nguồn và tiêu chuẩn công khai, không phải penetration
test, crypto review hay đánh giá hạ tầng relay đang chạy. Không có relay/service
hoặc ứng dụng mobile nào được tạo trong phạm vi này.
