$env:ComSpec = "C:\Windows\SysWOW64\cmd.exe"
& "$env:USERPROFILE\pg17\pgsql\bin\pg_ctl.exe" -D "$env:USERPROFILE\pg17\data" -l "$env:USERPROFILE\pg17\logfile.txt" start
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd C:\Users\cakir\paperclip\ui; node .\node_modules\vite\bin\vite.js"
cd C:\Users\cakir\paperclip\server
$env:DATABASE_URL = "postgres://postgres@127.0.0.1:5432/paperclip"
$env:PORT = "3100"
$env:HOST = "127.0.0.1"
$env:NODE_ENV = "development"
$env:PAPERCLIP_DEPLOYMENT_MODE = "local_trusted"
Start-Process "http://localhost:5173"
"y" | node --import tsx src/index.ts
