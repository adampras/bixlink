## BIX SPIN
- [x] Aturan putaran di server: jatah per tingkat staking, 50 BIXP per putaran, hadiah 0–1.000 BIX sebagai BIX aktif, kuota tersendiri, khusus jaringan Admin 1 + saklar Admin 2.
- [x] Halaman roda /spin, menu HUB, pengaturan di panel Admin 1 (Overview).
- [ ] Admin 1 mengisi kuota hadiah dan membuka saklar (posisi awal Tutup, kuota 0).

## Polesan Azure Pocket
- [x] Serasikan navigasi, kartu saldo, aksen ekosistem, kotak profit dan pratinjau tema tanpa mengubah fungsi.
- [x] Kompilasi awal OK; pemeriksaan ponsel menunjukkan dock obsidian dan tidak ada overflow. HUB/Wallet terhalang jendela Welcome yang muncul terlambat; tidak diulang. Tampilan akhir seluruh halaman belum terverifikasi.

## Azure Pocket Appearance
- [x] Tambahkan pilihan tema biru–putih–mint, warna terpusat dan penyesuaian ekosistem tanpa mengubah fungsi.
- [x] Kompilasi dan tiga tes tema lulus. Satu pemeriksaan layar terhenti karena akun pratinjau tidak memiliki akses Admin 1; tidak diulang. Tampilan akhir semua halaman dan penyimpanan tema global belum diuji dari akun Admin 1.

## BIXTOK LIVE tanpa staking
- [x] Buka akses LIVE untuk semua member di seluruh jaringan; tetap wajib masuk dan mengikuti saklar LIVE.
- [x] Perbarui petunjuk member/admin. Uji rollback lulus: kedua jaringan tanpa staking bisa mulai LIVE, saklar tertutup dan belum masuk ditolak. Streaming kamera di HP belum diperiksa.

## Perapian HUB dan kontrol CS
- [x] Kontrol CS hanya untuk akun Admin 1; akses desain jaringan tidak lagi menampilkan kontrol CS.
- [x] Hapus kedipan dan kilau bergerak; aksen warna lebih terang, kartu dan pemisah kategori lebih rapi.
- [x] Tiga tes akses lulus dan build OK. Pemeriksaan layar sekali terhalang jendela Welcome; tidak diulang sesuai permintaan hemat kredit.

## Staking saldo virtual (Admin 1 dan akun pilihan)
- [x] Staking Admin 1 gagal "statement timeout": pemeriksaan dana dilewati untuk Admin 1 dan akun pilihan, staking dicatat sebagai dana virtual. Uji rollback: Admin 1 500 USDT 77 ms, akun pilihan berhasil, pilih-diri dan saldo kosong ditolak.
- [x] Daftar akun pilihan di panel Admin 1 (Overview, di bawah saklar metode staking).
- [ ] Mengisi akun pilihan menunggu ID BIX/username dari pemilik.

## Persetujuan akun pinjaman dari chat CS
- [ ] Panel pinjaman di chat CS (khusus jaringan Admin 1), nilai siap pilih, persetujuan langsung staking 360D tanpa saldo wallet, pesan otomatis ke member.
- [ ] Uji aturan di database (dibatalkan) dan tampilan di HP.

## Transfer BIX mandiri dan wallet Dev Buyback
- [x] Saklar transfer BIX pada menu Member, daftar akun pilihan berpaginasi dan penegakan izin pengirim; jaringan lain tidak berubah. Posisi awal Buka mempertahankan pengaturan sebelumnya.
- [x] Kolom wallet USDT BEP-20 pada Dev Buyback, validasi wajib di formulir dan server, riwayat sendiri/peninjau mengikuti akses lama; penyelesaian tidak berubah.
- [x] Uji rollback: tutup menolak, member tidak bisa mengizinkan dirinya, admin memilih/menghapus akun dan membuka saklar, jaringan lain tidak berubah, alamat salah/nol/tanpa alamat ditolak. Lima unit tests lulus; panel nyata serta wallet di HP/desktop tanpa overflow/page error. Tidak mengirim transaksi riil.
- [ ] Menambahkan akun pilihan awal menunggu ID BIX/username dari pemilik.

## HUB flagship icons — Admin 1 preview
- [x] Create 21 optimized luxury icons, including star-shield BIXCARE without medical plus; large BIXTOK/CALL/GO trio, smaller balanced categories, search and pause effects.
- [x] Select only via existing account-keyed server Owner 1 answer; keep member launcher and service permissions unchanged.
- [x] Real Admin 1 phone/desktop checks pass: 21 icons, large trio, pause/play, search/clear, BIXCARE navigation, no overflow/page errors; actual non-owner account keeps the standard HUB. Two audience tests and automatic build pass.

## Admin 2 navigation tidy-up
- [x] Group searchable navigation into Ringkasan, Transaksi, Member, Staking, BIX & Harga, Bonus & Leader and Pengaturan; split long workspaces into focused sub-panels while preserving every permission and operation.
- [x] Verified with the real Admin 2 adminpanel account at 384px and 1280px: menu search, all panels, browser-back category sync and WD notification shortcut pass without overflow or page errors; no financial setting or transaction submitted.

## Admin 2 own BIX reference price and chart
- [x] Admin 2's Market tab saves a price and chart used only by its network; USD→BIX conversions follow it at once; Admin 1's market is no longer editable by Admin 2. Database self-check (restored): Admin 2 and a direct downline follow the new price, an Admin 1 member does not, unauthorised save refused.
- [ ] Not exercised: saving from the Admin 2 account's own panel, an Admin 2 member's HOME chart on a phone.
- [ ] Unchanged by earlier owner decision: BIX→USDT (swap, booster USDT withdrawal) and buyback stay on the base price; Mining page still shows the base price.

## 100% BIX staking, method switches and Admin 2 BIX supply
- [x] Two steps (owner's choice): buy BIX with withdrawable USDT at the reference price, then stake it; early unstake returns BIX; profit split and bonuses unchanged. Database self-check on a real member (rolled back): closed method refused, purchase moved 10 USDT to BIX once, no staking without bought BIX, no double staking, unstake returned BIX not USDT, closed USDT method refused on the direct path.
- [x] Three methods switched per admin network by Admin 1 with a delegation switch for Admin 2; 100% BIX starts closed. Admin 1 phone check: 7 switches, supply 1,000,000; Staking dialog with the method opened only in the test browser shows 3 methods and asks to buy BIX first.
- [x] Admin 2 BIX tab: supply as sales limit (owner confirmed) plus purchase, staking, sale, transfer and credit history.
- [ ] Not exercised: a real purchase and stake from the app, flipping a switch on live data, the Admin 2 account's own screens.

## Network register, profit transfer lock and bonus sources
- [x] Register button and its server path removed from Network; staking-profit USDT transfers refused in the database and the form (owner confirmed: profit only). Migration self-check refused a real member's profit transfer.
- [x] Wallet bonus card and Network Bonus tab (for accounts with boxes) removed; waiting bonuses move from the Active Bonus card on Profit. Each box opens its sources. Admin 1 phone check: six sheets, Network two tabs, Wallet, Transfer, no overflow; claim card seen with sample data only.
- [ ] Not exercised: a real bonus move from the new card, an Admin 2 network account (boxes switch off keeps its Bonus tab).
- [ ] Owner decision: should earnings stop at the cap (auto-freeze)? Not built.

## Cap indicator and loan passive-profit switch
- [x] Cap/reinvest card on Profit and a short line in the Bonus Aktif card (Wallet, Network); reference only, nothing stops at the cap.
- [x] Admin 1 switches loan passive profit per network and can open Admin 2's own switch; pause periods recorded in the database, self-checked on apply (all active stakes earn the same with no pause).
- [x] Review fixes: Open/clone periods are recorded so later access changes never rewrite past pauses; Staking and HOME live figures follow the pause. Six rule tests pass; Admin 1 phone check shows the three switches (ON, ON, closed), the cap card and the cap line, no overflow or page errors. No switch was flipped on live data.
- [ ] Not exercised: flipping a switch from the app, Admin 2's delegated view, a paused member's screens.
- [ ] Known limits: a member moved between admin networks, or a stake whose source later changes real↔milestone, is read with today's network/source for past pauses; migration 0295's self-check needs a leader in both networks on a fresh database.
- [ ] Owner decision: should earnings really stop at the cap? Not built.

## Real USDT transfers and BIX-128113 reconciliation
- [x] Real share travels with Deposit-source member transfers for every account; unused loans and clones pass nothing, Admin 1 and Open accounts pass in full. In-migration trial transfer (rolled back) confirmed the recorded share, the sender's reduced capacity and the recipient's gain.
- [x] Owner-approved reconciliation: two 1,000 USDT stakes (BIX-309103, BIX-260606) now real; BIX-128113 real turnover 6,900 USDT, VVIP 2 approved with 500 BIX; USDT balances of the three accounts checked unchanged. Not exercised: a member transfer from the phone app after publishing.

## BIXTOK host camera recovery
- [x] Prevent focus/keyboard and stationary preview counters from restarting a healthy host camera; preserve viewer recovery and guest audio.
- [x] Eighteen regressions pass; simulated host camera on the running app survives typing/focus/PiP and real visibility return, and ended camera reopens with playback resumed. All writes blocked; no real broadcast touched. Physical Admin 1 phone and multi-device guest audio remain unverified.

## Admin 2 withdrawal placement and notice wording
- [x] Move the review queue above Wallet finance and address controls; signed-in Admin 2 phone check confirms the queue comes first, without horizontal overflow.
- [x] Remove the Admin 1 processing wording from both queue and popup; own withdrawal now says “Penarikan akun Admin 2 · diproses Admin 2.” Signed-in own-request card verified.
- [x] Owner confirmed: enable own withdrawals in the type-specific authenticated review scope, retaining Wallet permission, pending-only updates, own-deposit and outside-network restrictions. Eight scope tests pass; signed-in Admin 2 sees Approve/Reject on its real pending request. No real withdrawal approved/rejected; actual settlement and fresh incoming popup not exercised.

## Admin 2 missing pending withdrawal
- [x] Diagnose the truncated referral tree; Bambang (BIX-895001) has a pending 20-USDT WD today, net 19 USDT.
- [x] Queue and review authorization now share paginated bix_reviewer_downline (also used by WD identities/alerts). Eight tests pass; signed-in adminpanel search shows Bambang / BIX-895001, 20 USDT gross, 19 USDT net, pending, with no page errors. Badge, popup, Owner Desk and SQL finance/identity paths checked; no withdrawal, balance or permission changed.

## HUB Cobalt Admin 1 preview
- [x] Apply cobalt/cyan glass, chrome title, subtle reflection and touch rings only to Admin 1; preserve member gold look and all operations.
- [x] Two audience tests pass; real Admin 1 phone/desktop HUB shows cobalt without overflow, BIXCARE navigation succeeds, no runtime errors. Simulated non-owner server answer retains the gold HUB; actual second-account check not performed. Automatic build OK.

## Twelve-month price clarification
- [x] Keep +$0.10 monthly for 12 months ($0.50 → $1.70); $5 DEX is an optional developer idea only. Existing start date and network switches preserved; database readback and five price tests pass.
- [x] Remove the scheduled-price badge from Stake; retain it on HOME. Signed-in Admin 1 phone check confirms HOME Stage 1/13 endpoint $1.70, optional DEX wording and no Stake badge; no runtime errors or transactions.

## Scheduled BIX reference price
- [x] Monthly +$0.10 schedule (or custom list) toward the planned $5, Admin 1 network + chosen accounts, Admin 2 switch; used for USD→BIX conversions. BIX→USDT stays base price (owner answer).

## HUB polish and full polish release
- [x] HUB icon in the bottom bar matches the other icons (size, brightness, active mark); BIX HUB page has a gold ring frame, foil title and gold-ringed icons that light on touch. Checked at 384px as a regular member.
- [x] All page polishes and the motion set released to every member (owner request 2026-12-10). Checked on a non-Admin 1 account: greeting, opening and pull-to-refresh on.

## Eight premium motion polishes (Admin 1 preview)
- [x] Opening sequence, gold loading shapes, glass top bar, HOME greeting, touch light, pull-to-refresh, transaction seal — released to all members 2026-12-10.

## Downloadable BIXLINK illustrated ecosystem presentation
- [x] Create a 10-page Indonesian PDF inspired by the uploaded luxury layouts, with four original fox illustrations, purple/gold/obsidian styling and expanded ecosystem explanations. All ten rendered pages inspected; text spacing corrected before delivery. Standalone chat download only; no app or financial changes.

## BIXGO Community Map auto-fill
- [x] GPS/map tap detects nearby named places and fills name, category (new: food, mall) and address; manual option for unnamed places. Verified at 384px with a simulated Singapore GPS position; 4 tests pass. Not submitted for real; not checked on a physical phone.

## BIXGO driver gas coupon and booking tidy-up
- [x] One-time 10 BIX fee-only coupon on driver approval; includes the 8 earlier approved drivers per owner confirmation. Database assertions passed for eight grants and unchanged coupons on repeated approval; fee-only tests passed.
- [x] Three payment choices (Cash, QRIS/Bank, BIX/USDT) verified at 384px signed out; members' History lists recorded trips; Share trip button; 12 tests pass.
- [ ] Driver coupon card, members' History and Share trip not opened on screen (no approved-driver or active-trip session here). Driver pickup-time estimate not added: no real data for it.

## BIXCALL top header and single menu
- [x] Remove doubled group heading/menu and search icon, keep create/join available from the main menu; signed-in form access verified without submission.
- [x] Remove duplicated room safe-area spacing (header y=0); signed-in real 687-member group and private conversation outside-tap dismissal verified at 384px, group/main menus at 1280px; 14 existing chat tests pass, automatic build OK. No messages or financial operations submitted; physical safe-area/device verification and publishing remain separate.

## BIXCALL groups of 5,000 (Paket 1)
- [x] "Jaringan Saya" picker lists up to 5,000 names; member lists render 50 at a time with search; jump-to-latest button with new-message count in private and group chat; Indonesian last-seen wording. Phone check with stubbed 300-member group passed (group room); private chat button and a real 5,000-member group not exercised.
- [ ] Paket 2 (BIXMALL/BIXGO) and Paket 3 (shimmer, menu clicks) offered, not chosen.

## Maintenance per network
- [x] Fix service-only ancestry lookup using only the authenticated caller ID; role exemptions still use caller RLS. Twenty-three regressions pass; temporary Admin 2 member sees maintenance in Wallet/BIXCALL after refresh and can open sign-in; same test member outside Admin 2 sees normal Wallet. Live switches and financial data unchanged; published site needs release.
- [x] Add separate Admin 1 / Admin 2 maintenance switches and messages, retaining global maintenance and operator/login access; no artificial delays or financial changes.
- [x] Twenty focused tests pass for independent network gates, messages and server owner-only access; signed-in owner panel fits 384px/1280px, save/reload verified with both switches normal. No live member outage induced; activated network views covered by tests only.

## Admin 1 staking join promo
- [x] Replace fixed tier awards with per-success package rewards, scoped to Admin 1 network; preserve past payouts.
- [x] Owner-only open/close switch and 14 non-retired package BIX values; closed at zero until owner sets amounts, real funds only by default.
- [x] Three Vitest tests and privileged rollback regression passed: real/assistance, Admin 2 ancestry, closed/pending/clone/email gates, per-stake credits, duplicate protection and retired tier no-op. Owner panel save/reload verified on phone/desktop without changing any reward amount.
- [ ] Live rewarded staking through member UI awaits owner opening promo and assigning package amounts; no actual member funds used for testing.

## Bank/QRIS per network
- [x] Admin 1 switches for the Admin 1 and Admin 2 networks in Saklar Sentral, server guard on new fiat ads/orders, Kripto | Bank / QRIS choice in Wallet Deposit/Withdraw.
- [x] Seven local currencies (IDR, MYR, SGD, CNY, INR, AED, ZAR), Official Merchants with BIX collateral reviewed by Admin 1, merchant buy ads for fast cash-out; in-database regression passed on apply.
- [x] Admin 1 panel (Wallet → P2P): merchant review, minimum collateral and merchant-only switch.
- [x] USDT through Official Merchants, counted as a real deposit (owner answered 2026-12-06); only withdrawable USDT can be sold; in-database regression passed on apply.
- [ ] Not exercised with real people yet: no merchant has applied, so no real local-currency trade has run. Selling USDT to a merchant skips the on-chain withdrawal fee and WD matching — owner not yet asked whether that is intended.

## BIXTOK social features
- [x] Tappable hashtags with hashtag page and trending list in search; comment replies, likes and creator pin; Not interested / Report with Admin 1 report list. Following tab already existed.
- [ ] Not built yet (suggested, not requested): duet/stitch, sound page, drafts and scheduling, creator statistics, per-video privacy, playback speed, subtitles, playlists.

## BIXTOK playback card
- [x] Phone playback card shows BIXTOK / BIXLINK GLOBAL instead of the host page name; it cannot be removed from a web page.
- [ ] Confirm on the owner's Android phone after publishing.

## Real deposit stakes on loan accounts
- [x] Loan allowance can no longer absorb a deposit-funded stake (190 at-risk loan accounts secured); sailormoon $10 and zaneti3102011 $10 stakes corrected to real with unchanged balances; held bonuses released to caricuan (0.50 USDT + 1 BIX) and kayaterus (25 matching rows). In-database regression passed on apply.
- [ ] eman78's $100 stake is the loan package itself, so cryptocuanyess's $10.105 stays held until target — by rule, not a fault.

## Loan accounts: real-cash protection and settlement
- [x] Real deposits can no longer be absorbed by an ended loan; ended loans close their package (22 existing expired accounts tidied, fighter88 corrected); 5x target settles the loan once and restarts loan profit from zero. In-database regression passed on apply.
- [ ] ali and kayaterus keep a $400 gap between loan record and running package — owner chose to leave them for now.
- [ ] No leader has reached the 5x target yet, so settlement has only run in the rollback test, not on a live account.

## Admin 1 Wallet/Users tidy-up
- [x] Split Wallet (review, addresses & recovery, P2P & revenue, BIX PAY, notifications) and Users (members, audit, reviewer) into sub-panels; remove duplicate swap/BIX PAY/transfer switches from Wallet, kept in Overview. Signed-in 384px/1280px check passed, build OK; no setting or transaction changed.
- [ ] Admin 1 sync still open (not requested yet): BIXMALL member-order monitoring, CS triage ticket view, global real-bonus summary.

## HUB Titanium Obsidian Gold
- [x] Merge BIXGAME/Fox Arena into daily services, strengthen category frames and add a champagne-purple outer frame with compact full-height Float layout; preserve finger tilt and access.
- [x] Verify signed-in 384px/1280px layout, consolidated daily services and BIXCARE navigation; automatic build OK, access and finances unchanged.

## HUB obsidian refinement
- [x] Replace bright yellow frames with thin mint, champagne and violet accents; consolidate five daily services and separate games, preserving visibility and access.
- [x] Verified signed-in 384px/1280px HUB, distinct 1px accents, finger tilt and release, scrolling without overflow and BIXCARE navigation; no runtime errors or financial changes.

## HUB gold polish and CS dismissal
- [x] Frame existing HUB categories and icons in bright 2px gold; group Float menus using shared pillars without changing owner visibility or service access.
- [x] Add a directly accessible X on the CS launcher, retaining session-only dismissal and existing chat controls; four tests pass and signed-in 384px/360px checks confirm dismissal persists after reload. CS enabled only in a test response, no global setting changed.

## Admin 2 detailed withdrawal popup
- [x] Display full incoming-WD details using existing scoped operations; omit the network label in Admin 2 only, preserve Admin 1 and all financial rules.
- [x] Verify signed-in Admin 2 queue and recorded-WD popup at 384px/1280px; full identity, net amount/address and completed status fit without runtime errors. Owner 1 readback retains Jaringan: Admin 2; six notification tests and automatic build pass; no transaction changed.
- [ ] Verify automatic popup on the next real incoming Admin 2 WD — no pending WD available during testing; recorded approved WD used for visual checks, no new financial request created.

## Shared transaction PIN recovery
- [x] Fix PIN focus/layer conflicts for all existing transaction callers with a shared Radix body portal, fail-closed missing host, single-flight protection and cancellation cleanup; balances, bonus rules and staking terms unchanged.
- [x] Eleven focused regressions pass; signed-in 384px/1280px checks confirm focused visible PIN, wrong-PIN rejection, outside-tap protection, cancellation/retry and correct-PIN transition to submission. All test POSTs blocked; no new stakes persisted; automatic build OK. Actual financial completion and physical member phones are not verified.

## Deposit-triggered sponsored bonus safety
- [x] Prevent recipient deposits from bypassing source checks for every loan/sponsored leader; shared insert/release gate preserves real-source access, original qualification and owner exceptions.
- [x] Restore Pitun's 141 assistance-source bonuses (209.339 USDT + 418.678 BIX) to pending with audit snapshots; approved 100 USDT deposit and stake unchanged. Owner-authenticated canonical readback confirms Wallet and withdrawable USDT both 100, BIX 0; reported 409 was not reproduced.
- [x] Run rollback regression assertions for loan/virtual, 100 deposit, real/mixed bonuses, 1000 capital lock, future matching, idempotency, Closed/Open; two existing unit tests pass, automatic build OK. Pitun's personal screen and physical-device refresh not independently verified; canonical readback used Admin1 access.

## Admin 2 sponsored leaders and withdrawal alerts
- [x] Add permission-gated Admin 2 creation of 5× sponsored leaders within its own downline, preserving pool and funding locks; requested Admin 2 Leader permission activated with other permissions unchanged.
- [x] Add shared scoped pending-WD badges, new-request popups and gesture-enabled chime for both admins; existing WD reviews and settlement unchanged.
- [x] Verify authorization with rollback assertions and signed-in temporary reviewer creation/readback (1000 assistance / 5000 target), header WD→Wallet navigation and phone/desktop fit; 12 unit regressions pass, automatic build OK, temporary leader/network/permissions removed.
- [ ] Verify audible new-WD alert on actual admin phones — requires a new authorized withdrawal and a prior tap in an open app; closed-app/locked-screen delivery is not implemented.

- [x] Extend switched Chronograph presentation to NETWORK and BIX PAY with quartz/carbon frames, crimson actions and four-color dock; signed-in Team/Bonus and Pay/Receive QR checked at 384px/1280px without overflow or runtime errors, no funds moved.
- [x] Apply reference Deep Teal staking design; signed-in All/Focus, existing 360D account restriction, confirmation/cancel and mobile/desktop dark/light readability verified; three package calculation tests passed, no funds moved.
- [x] Add staking detail confirmation and authoritative pending/receipt states, shared automatic wallet staking notifications, scoped matcha/orange polish and independent manifest-only wallet installation; signed-in confirmation/cancel and 24 wallet staking records verified at phone/desktop sizes, tests passed; no funds moved.
- [ ] Verify actual staking submission/completion and physical wallet home-screen installation — waits on owner-authorized financial transaction and phone installation; in-app notifications only, not background push.
- [x] Lock vUSDT sending to verified Owner 1 across both wallets, shared RPC and insert guard; non-owner RPC rejection and signed-in Owner 1 form verified without moving funds.
- [x] Enforce 500 BIX minimum developer buyback request and approval for all authorized reviewers; 499.99 rejected, 500 passed amount validation, shared boundary tests passed; no financial records created.
- [x] Add compact 10-page English company PDF in Marketing using dated current terms, original fox/wallet artwork and reference black/neon styling; fixed initial text-fit issue, inspected all pages and verified signed-in download, preview navigation and phone fit. Eight tests passed.
- [x] Polish Sovereign Wallet unified account/Web3 sign-in, four mode-specific actions, real gas status, interactive market/chart filters/watchlist/depth and offline snapshots; no running ticker. Eleven tests passed; phone/desktop, signed-in receive QR and watchlist verified without funds moved. Physical wallet signature remains device-dependent; no fabricated P&L or depth.
- [x] Make Sovereign Wallet self-contained: in-place sign-in/out, authenticated BIX transfer review, separate virtual USDT, receive/scan/history, language and streamlined profile; signed-in phone navigation and self-recipient rejection verified, 11 tests passed, no funds moved. Physical camera, installation, credential login and real transfers remain unverified.
- [x] Compact Profit heading and collapsible per-stake details; move Network account to top and search into Leader Bonus Hub; automatic build passed, financial logic unchanged.
- [ ] Verify polished Profit and Network signed-in phone/desktop interactions — blocked by preview session remaining on Restoring your session, including after minting a fresh self session.
- [ ] Require manual email/username login after email registration without storing passwords.
- [ ] Build Owner 1 loan-package editor with authoritative save/readback and unchanged existing loans.
- [x] Implement scoped real activity, direct-member radar, flash events and withdrawal circuit breaker; server scope confirms Owner 2 ancestry exclusion, owner save/readback and radar WhatsApp tested on phone, rule tests pass.
- [ ] Verify live Telegram growth commands and withdrawal pause with authorized transactions — waits on owner-approved transaction testing; no financial records fabricated.
- [x] Connect Cloud authentication and database.
- [x] Center consortium profile popups, add illustrative portraits, and harmonize the landing title with the uploaded artwork; verified all five profiles at phone and desktop sizes.
- [x] Present lightweight splash previews and implement selected Cyber pulse minimalist v4 visual.
- [x] Prevent splash interruptions while writing announcements and verify draft saving.
- [x] Present clearer NETWORK tree previews and implement the chosen design after selection.
- [x] Synchronize BIXCOIN staking direct-referral bonuses with owner controls and verify ledger results.
- [x] Add admin-editable image and visibility controls for HOME spaces and landing columns.
- [x] Separate landing from account access with LAUNCH APP in the header.
- [x] Present registration design previews for selection.
- [x] Apply selected numbered registration design while retaining the existing signup flow.
- [x] Create staking, package, referral, and settings schema.
- [x] Build landing, member, admin, and sign-in pages.
- [x] Navigation HOME/WALLET/STAKE/BOOST APY/NETWORK/PROFILE.
- [x] Wallet deposit (copy/QR), withdraw with fees, history + filters; admin review.
- [x] NETWORK page: plan, matching unlock rule, sun tree.
- [x] Move the public landing experience to the pre-login/register entry.
- [x] Replace HOME with staking statistics, BIX/USDT fixed-price chart, live major-token market data, tokenomics, RWA, income sources, and roadmap.
- [x] Add a two-way BIX/USDT simulated swap flow with wallet history and admin review.
- [x] Make the member referral URL directly copyable from the member experience.
- [x] Verify signed-in HOME, WALLET closed-swap, BOOST APY, and admin access with the confirmed owner session.
- [x] Hide member navigation from public landing and show it only after sign-in.
- [x] Automatically assign referral codes after registration or first sign-in.
- [x] Add admin-controlled swap availability with a Coming soon closed state.
- [x] Restore reliable live major-asset charts with explicit fallback states.
- [x] Rebuild BOOST APY around BIX stake volume, duration, 30% BIX allocation, and a premium animated robot fox.
- [x] Audit and repair incomplete menu and button flows end-to-end.
- [x] Polish NETWORK statistics and referral tree for desktop and mobile readability.
- [x] Move PROFILE to the top-right header with a five-language selector and remove it from bottom navigation.
- [x] Apply Paket Hemat 7 professional crypto-terminal polish to HOME for local and global market credibility.
- [x] Paket Hemat 8: rebuild BOOST APY as an exclusive yield-engine terminal (engine readout panel, tier ladder, 70/30 allocation panel).
- [x] Add owner control to switch the BOOST APY visual between fox robot, reactor engine, and fox emblem.
- [x] Remove the duplicated HOME opening section below the header so members enter directly into the market overview.
- [x] Add a premium first-visit BIXLINK splash screen from the supplied fox artwork.
- [x] Polish the member-route transition: shared session cache, branded layout-shaped placeholder, and intent-based page preloading.
- [x] Replace the monotonous internal BIX market with Dark Ledger Premium and add owner-managed reference pricing.
- [x] BIX PAY: QR member-to-member instant BIX payments with owner open/close (Coming soon) and reversal.
- [x] Register FULL NAME + username; admin Clones tab: L1 clone accounts with BIX allocations, top-up anytime.
- [x] Leader program: members apply, owner approves/rejects up to 100 leaders with manual virtual USD from a $1,000,000 pool; WD of virtual balance gated by optional 3× direct turnover.
- [x] Replace the WALLET title with the supplied BIXLINK fox logo and switch the balance and Deposit button to white.
- [x] Move the supplied fox emblem into the header as the app-wide brand mark (header, profile avatar, loading placeholder) and open WALLET directly on the balance panel.
- [x] Redesign the STAKE page as Obsidian luxury pro: gold BIXCOIN glow title, 21 JUTA BIX TOKEN supply strip, luxury package cards with gold prices, Popular/Max yield notches, violet Stake Now buttons.
- [x] Replace the NETWORK sun diagram with an unlimited-depth referral tree selected from visual previews.
- [x] Replace landing marketing-plan content with an admin-editable ecosystem and income narrative selected from visual previews.
- [x] Move registration to a dedicated page with a pasteable referral-code field; keep sign-in separate from the landing page.
- [x] Fix owner referral links so `/register?ref=...` always renders and pre-fills the code.
- [x] Present and implement the selected premium PROFILE redesign (Obsidian glass luxury).
- [x] Make English the default, activate five translated language choices, and add aligned Settings and update notifications in the header.
- [x] Restore the tricolor BIXLINK header wordmark, switch language selection to flag symbols, and add Malay, Vietnamese, and Thai.
- [x] Standardize locale-aware number/date presentation and complete route-specific search/social metadata.
- [x] Move Settings access into Profile and apply the selected Professional mobile console v2 design.
- [x] Show active staking profit in USDT and BIX with one-minute updates.
- [x] Add a dedicated PROFIT menu and clearer insufficient-balance staking feedback.
- [x] Restyle the BIXLINK header wordmark in one premium brand color.
- [x] Replace the footer trust narrative with international-standard automated-ledger, withdrawal-review, and BIXCOIN No SC disclosures.
- [x] Activate the BIXCOIN staking Booster with member status, focused actions, and a clear four-step explanation.
- [x] Add a one-time 1,000,000 BIX reserve vault visible only to the verified owner.
- [x] Remove the NETWORK eyebrow text above the page title.
- [x] Rebuild NETWORK as package-avatar member boxes with ID, staking value, and unlimited-depth turnover totals.
- [x] Add weekly qualification marker and weekly turnover reward display that resets at 12 AM.
- [x] Add withdrawal copy and limits: minimum $10, maximum $10,000 per day per account.
- [x] Apply compact wallet balance and remove its explanatory sentence.
- [x] Add owner-controlled legal, identity, readiness and market availability.
- [x] Build Market & Updates with real prices and owner-published announcements.
- [x] Verify flags and announcements end-to-end and phone/desktop layouts.
- [x] Fix failed Owner 2 assignment and verify persisted role through the owner panel.
- [x] Change the Owner 2 assignment button to white.
- [x] Add contextual category imagery with selected glass panels to HOME and landing, preserving admin edits and visibility.
- [x] Add matching Phase 1–6 roadmap images with glass captions and admin upload overrides.
- [x] Add original/Emerald/Graphite theme selection to the main admin, shared across public and member pages.
- [x] Verify saved themes persist and work across desktop/mobile main menus, restoring the original selection after testing.

- [x] Create eight persistent USDT package clones and verify owner editing, open/close, and member visibility.

- [x] Add show/hide My requests and verify signed-in staking history.
- [x] Preview replacement for landing packages, then implement selected admin-editable BIXLINK narrative section.
- [x] REWARD PLUS VIP 1–10 (team sales, one-time, owner review)
- [x] Full translation pass for 7 non-English languages
- [x] Add reference-inspired Royal Gold & Jade appearance without changing workflows; verify saved theme.
- [x] Make Owner 2 entry visible for the selected reviewer, preserving limited actions and clone isolation.
- [x] Credit one idempotent 10% virtual-USDT direct sponsor bonus per active referred stake.
- [x] Add editable footer content with an owner OPEN/CLOSED control while retaining risk disclosure.
- [x] Translate the 21 million BIX supply label and show IDR/MYR/CNY/INR/SGD/AED/ZAR wallet references.
- [x] Improve Royal Gold & Jade with clearer multicolor card accents and theme preview.
- [x] USDT direct 10% split 70/30, daily matching, bonus history toggle
- [x] Day/night mode toggle
- [x] Replace old/clone offerings with eight duration-selectable packages; archive eleven clones and preserve 34 existing stakes.
- [x] Add five duration APYs and availability controls to both panels with narrowly scoped reviewer authorization; verify Owner 1 saving.
- [x] Apply Presisi Ringkas v5; verify eight cards, five durations, 360D confirmation, mobile fit and APY tests.
- [x] Verify package saving signed in as Owner 2 without changing saved terms; no balance-changing stake test performed.
- [x] Apply selected Frosted glass luxe uploaded video to BOOST APY and landing; verify real playback, pause/play and mobile fit.
- [x] Add owner-controlled native BIX maximum 45%; verify owner save/reload and highest-tier estimate, preserving USDT packages and existing contracts. No balance-changing stake test performed.
- [x] Rename the USDT staking headline to STAKING CRYPTO; confirm its current APY is annual, calculated daily using /365.
- [x] Apply selected compact staking summary and move BOOST engine above its form; verified signed-in at 384px and 1280px, no overflow, video loaded, financial logic unchanged.
- [x] Implement selected Glassmorphism mobile hub: compact PROFIT, Spectrum Clear Glass (eight category colors), and glass header/wordmark. Owner save/reload verified; signed-in PROFIT/STAKING at 384px/1280px have no overflow, existing shared Emerald theme restored after testing, financial rules unchanged.
- [x] Implement selected Vivid Cyan Glass internal market with owner-controlled bounds, interval, intensity, bias and pause; owner save/reload, live movement and freeze verified at 384px/1280px. Simulation left paused after testing; ledger reference, swaps, rewards and balances unchanged.
- [x] Preview and implement selected BIXCOIN glass donut landing tokenomics, six proposed allocations, vision/mission, and poster; allocation/schedule tests pass and poster opens with no mobile overflow. Existing member financial terms remain unchanged.
- [x] Replace member HOME tokenomics with the shared latest version; verified signed-in HOME has one tokenomics, six allocations, no old heading or mobile overflow, and Space Grotesk amounts matching USDT packages.
- [x] Preview and apply selected Kaca minimal medium horizontal category/roadmap cards; owner-saved narratives persist and match member HOME/public landing, arrows work at 384px/1280px with no overflow, existing images/visibility/detail links retained, related tests pass.
- [x] Organize Owner 2 into APY, DOMPET (WLT-01 only), Market and Referral; signed-in save/reload verified for APY, WLT-01, reference, movement and referrals, other setting/wallet writes denied, four phone sections fit without overflow; Owner 1 keeps undelegated controls and team management.
- [x] Add uploaded BOOSTER replacement video choice without image mascots; owner save/reload and video pause/play verified, 500ms reactor splash and install icons load, reviewer heading ADMIIN PANEL applied; APY unchanged. Native APK packaging is not included.
- [x] Install approved clear-gold mining design below member Major Crypto with cleaned uploaded engine video; signed-in playback and pause/play verified, phone layout has no overflow, start stays disabled and no rewards are awarded.
- [x] Activate vBIX mining ledger and owner rate/boost controls with the approved daily rate and fixed active-stake boost.
- [x] Add independent owner Buka/Tutup mining visibility; saved close/open verified after reload and HOME hides/shows accordingly. Video advances with working pause/play, clear background blends into HOME, 384px layout fits; rewards remain inactive pending rate/boost approval.
- [x] vBIX mining ledger with 5-level network bonus; machine runs only after verified member presses Start
- [ ] Open vBIX→BIX conversion (1,000,000 BIX pool, 100 BIX/account) — waits on owner conversion rate
- [x] Show HOME live vBIX and recorded BIX balances; owner conversion controls persist, opening without a rate is blocked; RPC enforces pool/account caps. Conversion remains closed until owner supplies rate; no balance-changing conversion tested.
- [x] Add both uploaded transparent WebM videos to shared BOOST/landing choices; both play, saved video 1 matches public landing; video-1 splash duration saves and reloads.
- [x] Add BIXLINK Future Glass Appearance; owner save/reload verified, HOME balances and BOOST fit 384px with no overflow or runtime errors. Theme and video 1 left selected; splash kept at 0.5 seconds.
- [x] Add long narratives with tap-to-open detail popups for categories, roadmap and a new Marketplace category.
- [x] Presale reactor video: compact blended look + poster/WebM + member mute toggle for thruster sound.
- [x] Keep presale headings and balances readable outside the video vignette; verified mobile text and sound toggle.
- [x] Add the presale rocket to shared owner-selectable BOOST APY/landing videos; owner save/reload and real playback verified, previous selection restored, financial rules unchanged.
- [x] Remove duplicate package/NFT previews and add popup close; browser verified one confirmation after auto-dismiss.
- [x] Add 100 distinct NFT designs with owner additions and visibility controls; owner save/reload and public filtering verified.
- [x] Add and verify NFT Marketplace and member navigation; desktop/mobile fit and all 100 artworks verified.
- [x] Replace offered mascot/coin NFTs with clear-glass reactors matched to package and duration, preserving existing certificates.
- [x] Apply approved adaptive luxury marketplace, merchandise controls, and HOME/PROFILE access without header shop.
- [x] Verify owner product/image saving and removal, public visibility, package preview close, and mobile/light-mode layout; no financial transactions performed.
- [ ] Make Wallet color switches, staking profit controls and the selected splash easy to find; verify owner access and splash playback.
- [x] Separate APY from package editing and expose one-click all-package daily fluctuation; verified owner update for 14 packages.
- [x] Replace Join staking labels and add luxury presale purchase confirmation; verified acknowledgment and cancel without purchase.
- [x] Fix visible landing animation and replace three effects with wallet-only financial icon motion; verified moving canvas and three enabled wallet effects.
- [x] Add wallet quick actions, honest staking projection chart, pool-based presale availability, and scoped community simulation.
- [x] Add owner-editable eight-language marketing materials with member PDF and dated bilingual silent video downloads; verify exports and owner save/readback.
- [x] Repair presale stage persistence; verified Owner 1 price save/reload and open/close, restored original price and closed state without resetting orders.
- [ ] Consolidate duplicated owner menu controls without changing delegated permissions.
- [ ] Polish shared phone layouts and verify all public/member areas and owner navigation.
- [x] Marketplace: fox emblem header, 2x2 glow boxes, Sell/Buy Now buttons with order checkout via seller link.
- [x] Member header tools swipe left/right on phones.
- [ ] Real connected card payments for marketplace — waits on owner choosing a payment provider.

- [x] Compact landing and marketplace heroes; verify phone/desktop layout and collection actions.
- [x] Editable VIP Reward tiers (target + BIX) in Admin.
- [x] Group referral admin editor (Direct, Matching, RewardPlus, BIX).
- [x] NETWORK Leader Bonus Hub with matching matrix.
- [x] Presale purchase success receipt pop-up.
- [x] BIXZOOM room: gold center button, admin link/schedule/terms, BIX reward via passcode claim (owner-reviewed)
- [x] Popup auto-fit any image size
- [x] Compact STAKE details, remove duration-triggered popups and verify complete phone action labels.
- [x] Blend the landing coin backdrop and refine dimensional rotation using existing artwork; verify phone and desktop.
- [ ] Upgrade $7,000 PLATINUM NFT from the $5,000 pass; improve gold title contrast and emerald numbers; verify phone display.
- [x] Social links accept t.me/name, x.com/name or @name and auto-complete https.
- [x] Add TRADE to the member header menu.
- [ ] Verify institutional STAKE design and live ticker with a member from a selected owner network.
- [ ] Chinese as default language — waits on owner choosing fixed default vs Admin setting.
- [ ] BIX Studio launch — waits on owner credit price and top-up method.
- [ ] Fox Arena phase 2, full Trade terminal, purchase certificates, financial number styling (proposals).
- [x] Successful staking reveals refreshed history and live projection; movable edge-snapping chat; HOME top arrow; Owner 1 touch feedback switch. Phone interactions, signed-in history and owner OFF/ON saves verified; no new financial transaction performed.

- [x] 20 dev teams swipe deck under consortium + live activity ticker under presale countdown
- [x] Consortium Vault $2M (PIN) + Web3 Connect Wallet, both with Overview ON/OFF switches
- [x] Place private consortium access below the owner BIX reserve; polish Arena mission artwork and verify reward setting persistence. Phone/desktop checked; owner save displayed on member mission and original reward restored; six tests pass.
- [x] Modernize Arena hero, mission categories and animated compact welcome popup; verified 330px phone popup, loaded artwork, category filtering and no overflow; canonical welcome fallback and rule tests pass.
- [x] Add verified-account BNB wallet linking and signature login with single-use expiring challenges; enrolled a generated test wallet from the active account and logged into that same verified identity without funds; removed test mapping. Signature origin/nonce/purpose tests pass.
- [ ] Confirm BNB login on physical TokenPocket/Trust/MetaMask/Bitget wallets — waits on owner device testing; injected-provider flow is verified.
- [x] Enable signature-verified wallet auto-registration with wallet username and optional name/WhatsApp/recovery email; mobile/desktop registration, profile save and repeat same-account login verified, 12 tests passed, no automatic reward rows or roles. Physical wallet and real-email confirmation delivery remain owner-device checks.
- [x] Deposit route builder: Model 1 quota L6+ preview, Model 2 free ID + downline
- [x] Continue BIXGO: quick service search and driver earnings slips with period totals, payment filters, trip detail and CSV export; settlement unchanged. Ten tests pass; desktop/mobile search, Jastip entry and authenticated approved-driver filters checked. Actual-trip receipt/export awaits an authorized completed trip; no financial records created.
- [x] Add reasoned rider/driver/operator cancellation before start with no fee, driver photo/ID, assigned-driver GPS and supported-browser floating map. Nine tests passed; authenticated zero-fare pending cancellation saved/read back on phone; no payout created.
- [ ] Verify assigned-trip hold release with two authorized accounts, physical driver GPS/photo and floating map on supported devices — waits on an authorized active trip and physical device support; no arbitrary driver account selected.
- [x] Prepare ecosystem-first search metadata, public ecosystem overview, safe sitemap and AI reading guide; public phone/desktop rendering and navigation verified, two crawler-scope tests passed; live changes require publishing and subsequent crawler indexing.
- [x] RM 50-04 large watch modal (local + Jakarta time) and header badges
- [x] Add optional Capacitor push/GPS capability adapters, authenticated device registration, BIX CALL notification settings, browser-safe GPS fallback and native handoff documentation.
- [ ] Activate FCM delivery and verify locked-screen calls/background GPS — blocked by declined Firebase connection and external Android host/services plus physical-device tests.
- [x] Complete BIX CALL audio recovery checks: six regression tests pass; authenticated incoming-call simulation produces ringtone oscillators, stops after decline, and shows centered controls at 360px without runtime errors. Remote playback recovery checks all tracks before hiding retry controls.
- [ ] Verify actual two-phone/APK call audio — requires physical devices and an authorized second member; browser simulation does not verify remote speech.

- [x] Presale Fase 1 ($0.25, $100–$1.000, vesting 1%/hari 100 hari) + banner landing 2 bulan mulai 14 Nov 2026 00:00 WIB
- [x] Sweep stale-route blank screens: root retries now await shared invalidation; LIVE shows loading feedback. Fifty paths show no blank/missing-component error; nine tests and automatic build pass. Gated internal flows, physical APK and old published bundle remain unverified; records/permissions unchanged.
- [x] Fix BIX CALL voice-note playback (tap opened message menu), WA waveform + date separators; BIXTOK Watch & Earn BIXP (owner toggle, off by default).
- [x] Add eager shared router fallback for Profil dynamic-module failures; blocked-module recovery and signed-in retry verified on phone/desktop, ten regression tests and automatic build pass.
- [x] Sweep route/LIVE/map/scanner/call loading paths; 49 component endpoints HTTP 200, seven blocked-route fallbacks and signed-in Profile retry verified, offline guard and 12 tests pass. Connected preview inspection timed out; physical APK/published bundle unverified; records and permissions unchanged.
- [x] Continue gated BIXGO reference presentation: premium vehicle imagery, selection/payment cards, trip/receipt framing, merchant menu/cart and driver radar. Signed-in route/vehicle/payment choices checked at 384px and 1280px without overflow or runtime errors; 16 regression tests pass, existing access and transaction operations preserved.
- [ ] Verify BIXGO new merchant cart, incoming driver radar and completed passenger receipt with real records — blocked by no open food stores, incoming driver orders or recent completed trip in the available account; no orders/payments fabricated. Pixel-identical mockup, slider acceptance and tipping are not implemented.

## BIX CALL focused polish
- [x] Compact voice notes with integrated time/read receipts; actual audio play/pause verified, 46px bubble and 30px play control.
- [x] Restore visible group names and grapheme-safe avatars; existing group opening verified.
- [x] Modernize Boardroom lobby using existing create/join actions; real room list and code/video controls verified. Participant counts remain in connected rooms, not fabricated in lobby.
- [x] Keep conversation options inside each history card; menu opening and phone 384/430px plus desktop checked, six audio regression tests pass.
- [ ] Verify Boardroom creation/join in an authorized live session — awaiting a planned real call; no room records or external sessions created for this presentation change.
- [ ] BIX CALL sticker button (WA-style) for member-created stickers — next design, awaiting go-ahead
- [x] BIX CALL stickers: composer button, built-in BIX CALL/BIXLINK pack, member upload, instant send

## BIXTOK received gifts
- [x] Add content gift celebrations, incoming gift badges and balance notices using recorded net amounts; preserve existing claims and BIX/BIXP separation.
- [ ] Verify signed-in content/balance notices and phone/desktop fit without moving funds.

## BIXGO cross-city GPS dispatch
- [x] User reported successful BIXGO field testing on 25 November 2026; earlier physical-trip verification is reported, not independently observed.
- [x] Match nearby orders across city borders using private fresh driver GPS (motor 5 km, car 8 km), nearest-first listing and shared acceptance guard; preserve payment and store delivery rules.
- [x] Verify server radius/city/stale/missing-location rules, authenticated phone GPS update and permission-denied/retry flow; 22 regression tests pass, offline restored and test location removed, no order accepted or money moved.
- [ ] Verify physical two-device cross-city order acceptance — requires an authorized real driver/passenger trip; browser GPS simulation does not verify actual device location or dispatch speed.

## BIXGO bilingual clarity
- [x] Synchronize a two-option ID/EN selector across passenger, driver and merchant screens without removing other ecosystem languages; signed-in switch/reload verified.
- [x] Standardize service names, immediate service entry and payment groups; preserve recorded fares and existing payment rules. Mobile/desktop route, cash selection and unchanged user pickup notes verified without submission.
- [x] Expose real Food/Mart stores, categorize driver orders and organize merchant kitchen queues using existing operations; remove duplicate header/guide/stats and hide sample catalog behind disclosure. Twenty-nine regression tests pass.
- [x] Verify real road path and pickup notes; reuse existing BIX CALL controls and fix radar contacts to target the assigned driver. Phone/desktop no overflow or runtime errors; automatic build passes.
- [ ] Verify incoming driver cards, merchant kitchen queue actions and completed-trip contact/receipt with authorized real records — available account has no registered store or active/completed trip; no financial orders fabricated. Actual call connection is not verified.
- [x] Merchant delivery charges remain agreed by store/buyer, confirmed by user; no new automatic dispatch or expiry rule.
- [ ] Verify delivery-photo shortcut through existing BIX CALL photo attachment with an authorized active delivery — no active delivery in available account; no receipt-level photo ledger is added.

## BIXGO community map
- [ ] Add reviewed community points, GPS/photo consent, duplicate checks and configurable daily quota.
- [ ] Add BIXGO reward history, approved balance and atomic one-time transfer to Wallet; preserve existing trip settlements.
- [ ] Add Owner 1 reward settings, Marketing & Community budget shared with mining and point review; start closed with zero reward.
- [ ] Integrate approved points in map/address search with driver directions; verify member/admin flow and rule tests.

## Sponsored active-bonus access
- [x] Reconcile Nadi/Diharja's verified 100-USDT stakes with preserved historical debits and immutable deposit evidence; release six Andriyan bonuses totaling 10.12 USDT + 20.24 BIX. Fix already-staked loan capital double-counting in the liquid bonus lock; loan profit/capital terms and mixed-source guards remain unchanged.
- [ ] Release Andriyan's remaining 20 held bonuses (10.54 USDT + 21.08 BIX) — blocked by unverified Gagah deposit backing and Silverfang's 99.94-USDT/virtual-subsidy mix; Owner 1 real subsidy availability remains unverified. Actual Andriyan sign-in was declined, so his personal Wallet screen cannot be independently checked.
- [x] Add and activate Owner 1 global real-staking active-bonus WD switch; signed-in ON persistence verified at 384px/1280px, SQL rollback assertions and two control tests pass. Mixed-source/capital/profit/Closed locks and external WD review remain.
- [ ] Fund eligible mixed stakes only from verified available Owner 1 real USDT, preserving source audit and existing capital/profit locks; blocked by unverified source availability: Owner 1 approved deposits 203.70 USDT versus approved withdrawals 610 USDT, while owner-exempt displayed balance includes virtual funds. Do not use the displayed balance or cumulative deposits as spendable backing, relabel existing virtual funding, or release mixed-source bonuses before reconciliation. BIX-128113 remains unchanged.
- [x] Verify Owner 1 active-bonus-only access for sponsored leader/loan accounts through rollback SQL assertions covering owner/source guards, both asset locks, future matching and individual override; assistance profit/capital remain locked.
- [x] Add dedicated active-bonus switches from the top of Owner 1 Profile; two control tests pass, phone/desktop rendering and authenticated Andriyan switch persistence verified. Andriyan is active_bonus; BIX-128113 stays funded_vusdt. No virtual funds relabeled or mixed bonuses released.

## Verified staking funding automation
- [x] Recognize verified available deposit funds on new USDT/hybrid stakes without losing wallet debits; rollback tests verify a 100 USDT real stake and automatic USDT/BIX sponsor release, 99.94+1 mixed hold, evidence/debit/reuse guards, and 5000 capital/40 profit locks. Owner 1 phone UI confirms global and Andriyan switches ON; 141 historical stakes and 20 Andriyan mixed pending bonuses unchanged. No test transactions persisted; external WD approval unchanged.

## BIXGO friendly trip access
- [x] Add lightweight driver fast-track with verified real email, safety declaration, Owner 1 override and no free balances; fleet stays pending and suspended accounts cannot reapply or go online. This is not document authentication.
- [x] Add participant-only in-trip text chat, unread badge and quick messages without leaving BIXGO; retain unchanged BIX CALL voice/video as alternatives. Existing photo attachment remains a separate BIX CALL shortcut.
- [x] Improve existing gesture-unlocked order sound, coordinate-based navigation and pickup clarity without duplicating working features or changing fares/settlement; GPS failure no longer silently selects a landmark.
- [x] Verified temporary-driver registration, safety checkbox, duplicate/owner-setting restrictions, bidirectional chat UI, idempotent sends, direct-write/anonymous/unassigned/closed-chat rejection, suspended-account guards, ID/EN and opaque portal on phone/desktop. 34 regressions and six SQL assertions passed; all temporary zero-fare trip/chat/license records removed, no balances moved.
- [ ] Verify actual-phone order sound/vibration and closed/background notification behavior — physical phones and browser/OS support required; no new background-delivery guarantee.

## VIP 60:40 and Admin 2 administration
- [x] VIP 4+ require 60:40 balanced legs (VIP 1–3 single leg) at claim and approval; four rule tests pass.
- [x] Admin 2 Wallet: network finance summary, identities on deposits too, transaction search, Indonesian labels and colour guide; new Member tab with search.
- [ ] Verify Admin 2 screens with a real Admin 2 sign-in — not checked with a reviewer account.

## Deposit TxID screening
- [x] Reject disguised/unknown TxIDs before the queue; approval of TxID deposits requires on-chain proof
- [x] Owner 1 switch: lock/unlock manual approval of reported deposits without TxID (default locked)

## BIX CALL locked-phone ring and two-way voice
- [x] Send the callee's ring acknowledgement and early-cancel (requests were never sent), re-send the ring alert every 7 s until acknowledged, and use a new Android call channel with the phone's own sound.
- [x] Louder, limiter-protected remote voice in earpiece and loudspeaker modes for both sides.
- [ ] Verify locked-phone ringing and two-way voice on physical phones — needs two real devices; 19 of the last 26 calls went to members whose phone had no background-ring registration.

## Bonus lanes: real vs conditional
- [x] Leader qualification read identically in any session, held bonuses released automatically when a stake completes the leader target, one-time re-check of all held bonuses (none were entitled: 4,240 stay held, all assistance-sourced).
- [x] NETWORK → Bonus shows a real lane for everyone and a conditional assistance lane (recorded, held, reason, target progress) only for supported accounts; four rule tests pass.
- [ ] Verify the two cards signed in as a plain member and as a sponsored leader, and the automatic release with a real stake that completes a target — needs a member session / a real qualifying stake.

## Header tools and held-bonus archive
- [x] Phone header: tools rail scrolls sideways again, GLOBAL chip hidden and WD pill shortened for signed-in phones so all tools fit.
- [x] Owner 1 card (Leadership & Team → Leader bersponsor): archive held assistance bonuses older than 7/14/30 days and restore them; flagged in place, nothing deleted; rule test passes.

## BIXMALL direct payment and layout
- [x] Sellers save a QR image and bank account; buyers check out with QR or bank transfer, report payment, sellers confirm the money and ship with courier/tracking, buyers confirm arrival. No balance moves.
- [x] Page split into Shop / My orders / My store with waiting-order badges; Indonesian and Malay wording added.
- [ ] Run one real order between two member accounts (place → pay → confirm → ship → received) — needs two member sessions, one with an active stake for a product slot.

## BIX CALL polish (stickers, attachments, call history, scanner, HUB icon)
- [x] Sticker sheet tidy, attachment panel closes on outside tap, extra redial button removed, scanner centred with a compact member pass, plain grid HUB icon in the BIX CALL dock.
- [ ] Confirm the scanner with a real phone camera — the sandbox browser has no camera, only the layout was checked.

## BIXTOK remove paid video verification
- [x] Remove video AI calls, preserve ordinary owner-configured rewards and clean AI reward controls/labels.
- [x] Eight focused tests passed; signed-in test video earned 0.05 BIX without a review score and read back in Balance history; test video and allocation removed, automatic build OK.

## BIXCALL compact group header and menu alignment
- [x] Remove the duplicate Live Class banner; retain the red header join action.
- [x] Verify header menu alignment and compact group presentation on mobile and desktop (signed-in test account, mocked chat/group data; menu centres within 1px in classic/lux, one join action; nine existing chat tests passed).

## BIXGO map: instant verification and reward vault
- [x] Valid points verified on submit (budget-checked), Admin 1 switch for manual review, reject-before-payout for fake points.
- [x] Map reward vault with 100 BIX minimum transfer to the main Wallet (Admin 1 can change it); rule check and tests pass.
- [ ] One older point is still waiting for Admin 1 review (sent before instant verification).
- [x] Lock-screen BIX CALL: native full-screen call screen, continuous ringing, hang-up stop, data-only calls for APKs that announce the call screen; Android code compile-checked.
- [ ] Build the new APK with the GitHub workflow, install it on two phones and confirm a locked phone rings and shows Jawab/Tolak — needs the owner's GitHub run and real devices.

## Admin 2 WD details and own-withdrawal notice
- [x] Admin 2 queue cards restored to full requester details with Approve/Reject; Admin 2's own withdrawal is notified and listed (read-only, Admin 1 decides). Checked signed in as Admin 2 on a phone-size screen; six scope tests pass.
- [ ] The pop-up for a brand-new incoming WD was not triggered in the check — it appears only when a new request arrives while Admin 2 is online.

## Refined Profit first impression
- [x] Existing claim cards moved first; compact cap details and tidy source grid, no financial changes.
- [x] Build OK; signed-in phone (384px) and desktop (1280px) checks confirm claim-first order, six source cards, expandable cap and stake details, and no horizontal overflow. No claim or live switch pressed.

## Minimal solid Profit cards
- [x] Compact separate Active/Milestone claim cards with emerald/slate solid surfaces and unchanged claim controls.
- [x] Build OK; signed-in 384×631 and 1280×1800 checks passed: solid backgrounds, 150px claim cards, no horizontal overflow, cap/stake expansion unchanged. No claims or switches pressed.

## Solid compact Cap Status placement
- [x] Move cap after the source boxes, below the final Milestone; solid indigo card with stronger percentage/bar and remaining amount, no financial changes.
- [x] Build OK; signed-in 384×631 and 1280×1800 checks pass: cap below final Milestone box, solid indigo, 28px percentage/10px bar, compact height, working breakdown and no overflow. No claims or switches pressed.

## Solid branch Network and VIP
- [x] Branching compact solid status cards, recorded VIP crown, no-loan hiding; preserve network and finance rules.
- [x] Admin 1 switch for Admin 2 and descendants, closed default retains classic presentation.
- [x] Six classification/cycle tests pass; signed-in Admin 1 branch/detail/search and 384px/1280px solid-card layout verified. Admin 1 switch shown OFF; signed-in Admin 2 sees classic Network and server rejects its attempt to open the switch. No live switch flipped; descendant-account view with switch ON not exercised.

## Passive profit indicators and Admin 2 cap switch
- [x] Profit: ready / claimed so far / left to cap strip with the member's own passive claim history.
- [x] Admin 1 (Users → Profit Pasif Member) and Admin 2 (Member tab): passive profit per member with claim history, approved withdrawals and cap status.
- [x] Admin 2 cap switch, enforced by owner's answer "Hentikan di batas": claims of passive profit and bonuses stop at the package cap for the Admin 2 network; starts at Tanpa Capping. Rollback test on a real Admin 2 network member passed.
- [ ] Not exercised: flipping the live switch, the Admin 2 account's own screen, and a real member claim at the cap.

## Deposit & WD Fiat QR 5 negara
- [x] Wallet → Deposit/Withdraw: pilihan "QR 5 Negara" (IDR, MYR, SGD, INR, CNY) yang meneruskan ke meja Merchant Resmi dengan USDT terpilih.
- [x] Saklar mandiri (utama + per negara) di panel Admin 1 (Overview) dan panel Admin 2 (Member).
- [x] Aturan saklar mandiri diterapkan (migrasi 0325).
- [ ] Belum diuji di layar: saklar mandiri dan satu pesanan Merchant Resmi.

## Deposit QRIS resmi (bixlink go) — jaringan Admin 2
- [x] Wallet → Deposit → QRIS: nominal rupiah, kurs saat itu, QRIS resmi (tahan untuk lihat), unggah bukti, baca otomatis (Cocok / Perlu Cek / Duplikat).
- [x] Saldo tertunda tidak bisa dipakai; masuk saldo USDT riil hanya setelah admin menyetujui; ditolak = tidak masuk.
- [x] Panel admin kedua → Transaksi → Deposit QRIS: saklar buka/tutup (awal Tutup) dan antrean.
- [ ] Belum diuji dengan bukti transfer sungguhan dan akun admin kedua di layar.

## Panel Admin 2: member riil/pinjaman, tanda deposit, arsip, WD rupiah
- [x] Daftar member menandai Deposit Riil / Pinjaman / Riil + Pinjaman / Belum Ada Dana dengan filter, jumlah dan rincian deposit.
- [x] Tanda deposit masuk (hijau) di bagian atas, terpisah dari tanda WD (merah), plus pemberitahuan sekali saat ada deposit baru.
- [x] Nonaktifkan & arsipkan akun pinjaman tanpa dana riil (bisa dipulihkan), riwayat tetap tersimpan.
- [x] WD rupiah ke rekening: saklar di Transaksi → Deposit QRIS (awal Tutup), USDT ditahan, admin transfer manual lalu Selesai transfer.
- [x] Aturan diuji di database (dibatalkan otomatis) dan kompilasi OK. Tampilan di HP belum diperiksa.
- [ ] Admin 2 membuka saklar WD rupiah bila sudah siap.

## Paket Cepat panel admin
- [x] Judul dan bahasa panel dirapikan; tiga kartu antrean dibedakan warnanya.
- [x] Empat saklar dilipat di Member; saklar profit pinjaman duplikat dihapus.
- [x] Kompilasi OK. Pemeriksaan layar dicoba sekali, terhalang jendela sambutan; tampilan panel belum terverifikasi.
