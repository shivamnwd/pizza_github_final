@echo off
echo Starting Pizza Ordering System...
echo.
cd /d "C:\Users\Administrator\Desktop\pizza_frontend_final"
echo Current Directory: %CD%
echo.
echo Installing dependencies...
npm install
echo.
echo Starting server...
npm start
pause

