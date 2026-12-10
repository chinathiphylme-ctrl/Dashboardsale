@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem ดึงออเดอร์ Pancake ขึ้น Dashboard ทันที (สั่ง task "Hylme Pancake Sync" ตัวเดียวกับที่รันเองชั่วโมงละรอบ - ถ้ากำลังรันอยู่จะไม่รันซ้ำ)
rem sync_force.flag = กดเอง: ไม่ต้องรอครบชั่วโมง แต่ต้องห่างรอบก่อน 10 นาที (Pancake เตือนถ้าดูออเดอร์เกิน 5,000/ชม.)
rem 8 ธ.ค. 69: ตัวดึงอ่านเฉพาะออเดอร์ที่แก้ไขใน 45 วัน (~10 วินาที) ทั้งรอบ ~1-2 นาที · ระหว่างรอแสดงเวลา + log ใหม่
powershell -NoProfile -Command "if((Get-ScheduledTask -TaskName 'HYLME Auto Update' -ErrorAction SilentlyContinue).State -eq 'Running'){exit 1}"
if errorlevel 1 echo ⚠ ตอนนี้ CRM กำลังอัปเดตอยู่ เครื่องจะช้าลง รอบนี้อาจนานกว่าปกติ
for /f %%n in ('powershell -NoProfile -Command "if(Test-Path 'private\pancake_sync.log'){@(Get-Content -Encoding UTF8 'private\pancake_sync.log').Count}else{0}"') do set BEFORE=%%n
echo กำลังดึงออเดอร์ Pancake ขึ้น Dashboard (ปกติ 1-2 นาที) ...
type nul > "private\sync_force.flag"
schtasks /run /tn "Hylme Pancake Sync" >nul 2>&1
if errorlevel 1 goto notask
powershell -NoProfile -ExecutionPolicy Bypass -File "tools\sync_now_wait.ps1" -Before %BEFORE%
echo.
echo เสร็จแล้ว - กดรีเฟรชหน้า Dashboard ได้เลย
pause
exit /b 0
:notask
echo ไม่พบ task "Hylme Pancake Sync" - ดับเบิลคลิก SETUP_PANCAKE_SYNC.bat ก่อน
pause
exit /b 1
