const fs=require('fs'),path=require('path'),es=require('esbuild'),I=require('lucide')
const v=path.join(__dirname,'..','ui','vendor')
fs.mkdirSync(v,{recursive:true})
const icons='Plus Search ChartNoAxesCombined Layers PanelsTopLeft PanelLeft PanelLeftClose PanelLeftOpen Settings2 SquarePen SquareArrowOutUpRight Settings Star StarOff Sparkles ChartSpline AlignLeft Loader LoaderCircle CircleStop ShieldCheck Shield Ellipsis EllipsisVertical SquareUserRound Square Terminal SquareTerminal Folder FolderOpen CornerDownLeft ArrowRight ArrowUp ArrowUpRight ArrowLeft ArrowDown ChevronUp ChevronRight ChevronLeft ChevronDown ChevronsUpDown SlidersHorizontal Menu BookOpen Copy CopyCheck Check CheckCheck CheckCircle2 CircleCheck CircleAlert X Minus Maximize Maximize2 Minimize2 Minimize Pin PinOff GripHorizontal GripVertical Box Bell Info Paperclip MessageCircle MessageSquare TextQuote File Image FileText Cpu Monitor Activity Zap Home House Command LayoutGrid Circle CircleDashed CircleDot Clock Clock3 Clock4 Gauge Timer Send SendHorizontal ChartColumn ChartLine CalendarDays Calendar Flame Aperture ScanEye Eye EyeOff FileCode RotateCcw RotateCw Undo Split Play Pause ExternalLink Pencil Trash2 Settings RefreshCw Sun Moon Waves Orbit Lightbulb Cloud Code Code2 CircleHelp FilePlus2 BookMarked Wifi WifiOff HardDrive ArrowDownToLine ListFilter Filter Keyboard Expand Shrink ArrowLeftRight Fullscreen Scan Blocks CloudMoon Sparkle Laptop BrainCircuit CornerUpLeft CornerUpRight AppWindow Glasses UserRound Pointer BatteryMedium CircleGauge Palette MousePointer2 SquareChartGantt Focus ScrollText SquareStack AudioLines ShieldAlert Undo2 Paperclip MessageSquareText Columns2 CopyPlus ArrowUpDown'.split(' ')
const found={}
for(let k of icons){
  if(!I[k]){console.log('no icon',k);continue}
  found[k]=I[k].map(([name,attr])=>'<'+name+' '+Object.entries(attr).map(([a,b])=>a+'="'+b+'"').join(' ')+'/>').join('')
}
fs.writeFileSync(path.join(v,'icons.js'),'window.icons='+JSON.stringify(found)+';')
const langs='bash c cpp csharp css diff go ini java javascript json latex markdown plaintext python powershell ruby rust sql swift typescript xml yaml'.split(' ')
const contents=`import DOMPurify from 'dompurify';import {marked} from 'marked';import hljs from 'highlight.js/lib/core';import renderMath from 'katex/contrib/auto-render';`+langs.map(k=>`import ${k}HL from 'highlight.js/lib/languages/${k}';hljs.registerLanguage('${k}',${k}HL);`).join('')+`window.markdownKit={marked,DOMPurify,hljs,renderMath}`
es.buildSync({stdin:{contents,resolveDir:__dirname},outfile:path.join(v,'markdown.js'),bundle:true,format:'iife',minify:true,legalComments:'eof'})
const kpath=path.join(__dirname,'node_modules','katex','dist')
fs.mkdirSync(path.join(v,'fonts'),{recursive:true})
for(const f of fs.readdirSync(path.join(kpath,'fonts')))if(f.endsWith('woff2'))fs.copyFileSync(path.join(kpath,'fonts',f),path.join(v,'fonts',f))
fs.writeFileSync(path.join(v,'katex.css'),fs.readFileSync(path.join(kpath,'katex.min.css'),'utf8').replace(/,url\(fonts\/[^,)]+\.(woff|ttf)\) format\("[^"]+"\)/g,''))
let notices=[]
for(const pkg of ['lucide','dompurify','marked','katex','highlight.js']){
 const base=path.join(__dirname,'node_modules',pkg),version=JSON.parse(fs.readFileSync(path.join(base,'package.json'))).version
 notices.push(pkg+' '+version+'\n\n'+fs.readFileSync(path.join(base,'LICENSE'),'utf8'))
}
fs.writeFileSync(path.join(v,'NOTICES.txt'),notices.join('\n\n\n'))
