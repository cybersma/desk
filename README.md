# CyberSMA Desk — Service Desk & Helpdesk

Cổng tiếp nhận yêu cầu hỗ trợ IT (Self-service portal) & bảng điều khiển Agent có **SLA, CSAT, liên kết chéo Docs (gợi ý SOP/Runbook) và IT Asset (tra cứu thiết bị nhân viên & đẩy ticket leo thang)**.

## Kiến trúc
- **Worker:** `cybersma-desk`
- **Database:** `cybersma-saas-shared` (prefix `desk_`, `migrations_table = "desk_d1_migrations"`)
- **Domain:** `https://desk-<workspace-slug>.cybersma.org` (proxy qua `cybersma-platform` Service Binding `DESK_SERVICE`)
- **Service Bindings liên-SaaS:**
  - `DOCS_SERVICE` → `cybersma-docs` (gợi ý bài viết công khai khi tạo ticket + tìm SOP/runbook nội bộ cho Agent)
  - `IT_ASSET_SERVICE` → `it-asset` (xem thiết bị/license của người gửi + nút **Đẩy sang IT Asset** tạo `it_tickets`)
- **Secrets bắt buộc:** `DESK_SESSION_SECRET`, `PORTAL_SERVICE_TOKEN`, `PLATFORM_SSO_SERVICE_TOKEN`, `DOCS_SERVICE_TOKEN`, `IT_ASSET_SERVICE_TOKEN`.

## Kiểm thử & Triển khai
```bash
npm run check:shared-d1
npm test
npm run migrate:remote
npm run deploy
```
