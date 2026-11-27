@echo off
netsh advfirewall firewall add rule name="Maize EWS (3000,8081)" dir=in action=allow protocol=TCP localport=3000,8081 > "C:\Users\NEXUS\Downloads\maize-ews-system\fw.log" 2>&1
echo EXIT=%ERRORLEVEL% >> "C:\Users\NEXUS\Downloads\maize-ews-system\fw.log"
