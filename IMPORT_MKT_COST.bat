@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem นำเข้า MKT cost (รายเพจ + แยกสินค้า) จากไฟล์เติมข้อมูล 14 พ.ย. 69 เข้า Dashboard - ใช้ครั้งเดียว
echo === ตัวเลขก่อน / หลัง (ยังไม่บันทึก) ===
node tools\ads_import.mjs private\ads_import_20261114.json
if errorlevel 1 goto fail
echo.
set /p OK=ตัวเลขถูกต้อง ให้บันทึกลง Database ไหม? พิมพ์ y แล้วกด Enter: 
if /i not "%OK%"=="y" goto cancel
node tools\ads_import.mjs private\ads_import_20261114.json --apply
if errorlevel 1 goto fail
echo.
echo เสร็จแล้ว - หน้า Dashboard จะอัปเดตเองภายใน 1 นาที
pause
exit /b 0
:cancel
echo ยกเลิก - ไม่ได้บันทึกอะไร
pause
exit /b 0
:fail
echo ไม่สำเร็จ - ดูข้อความด้านบน (ไม่มีอะไรถูกบันทึก)
pause
exit /b 1
