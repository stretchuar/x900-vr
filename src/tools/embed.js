// Reads X900_Simulator_Config.xlsx exactly as the browser does and writes src/data/config_embedded.json
// (the fallback copy built into the pages). Needs the xlsx package: npm i xlsx@0.18.5 (path via XLSX_PATH).
global.XLSX=require(process.env.XLSX_PATH||'xlsx');
const fs=require('fs'),path=require('path'),XC=require('../xcfg.js');
const root=path.join(__dirname,'..','..');
const raw=XC.fromXlsx(fs.readFileSync(path.join(root,'X900_Simulator_Config.xlsx')));
fs.writeFileSync(path.join(root,'src','data','config_embedded.json'),JSON.stringify(raw));
console.log('embedded config:',Object.keys(raw).length,'sheets, active scenario',XC.active(raw));
