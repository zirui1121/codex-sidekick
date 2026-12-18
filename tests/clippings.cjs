'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path')
const root=path.join(__dirname,'..','skin')
const script=name=>fs.readFileSync(path.join(root,name),'utf8')
const ctx={setTimeout,clearTimeout}
vm.createContext(ctx)
vm.runInContext(script('extract.js')+'\n'+script('notation.js'),ctx)

test('11 quote association preserves code lines, order and original punctuation',()=>{
 const a=[{quote:'int *p = a;\n*p++;',question:'先取值吗？'},{quote:'a[3]',question:'  越界了吗？  '}]
 assert.equal(ctx.clipQuestions(a),'【第 1 处】\n> int *p = a;\n> *p++;\n提问：先取值吗？\n\n【第 2 处】\n> a[3]\n提问：越界了吗？')
})
test('12 when the active editor changes the requested edit stays uncommitted',async()=>{
 const editor={localName:'textarea',isConnected:true,maxLength:70,value:'原文',focus(){ctx.document.activeElement=this},setRangeText(){throw Error('draft overwritten')}}
 ctx.document={activeElement:null}
 let sequence=0
 assert.equal(await ctx.appendClip(editor,'另一句',()=>++sequence===1),false)
 assert.equal(editor.value,'原文')
 editor.maxLength=2
 assert.equal(await ctx.appendClip(editor,'另一句',()=>true),false)
 assert.equal(await ctx.appendClip(editor,'  ',()=>true),false)
})
test('12 no raw quotes, drafts or formulas sent to the host or saved as preferences',()=>{
 const lib=require('../skin/bundle.cjs')
 const original='secret fixture 34'
 assert(!JSON.stringify(lib.options({questions:original,transfer:original,formulas:original,cargo:original,notes:original})).includes(original))
 const code=['extract.js','clippings.js','notation.js'].map(script).join('\n')
 assert(!/fetch\(|new WebSocket|XMLHttpRequest|localStorage|sessionStorage|indexedDB|clipboard\.read|\.submit\(|requestSubmit\(|\.innerHTML\s*=|\.outerHTML\s*=|postMessage\(|console\.|\.execCommand\(/.test(code))
 assert(!/KeyboardEvent|\.click\(\)/.test(code))
 for(const a of ['send','commit','append','copy','transfer','formula','account'])assert.throws(()=>lib.action(a))
})
test('14 isolate one complete expression even if a paragraph follows its closing bracket',()=>{
 const formula='\\frac{1}{2}'
 for(const [start,end]of [['$','$'],['$$','$$'],['\\[','\\]'],['\\(','\\)'],['```math\n','\n```'],['`','`']]){
    const result=ctx.clipTeX(start+formula+end);assert.equal(result.tex,formula);assert.equal(result.extra,false)
 }
 const extended=ctx.clipTeX('\\['+formula+'\\]后面正文')
 assert(extended.extra);assert.equal(extended.tex,formula)
 assert.equal(ctx.clipTeX('$a\\$b$').tex,'a\\$b')
 assert.equal(ctx.clipTeX('\\[x+1').tex,'\\[x+1')
})
test('14 bundled offline math supports fractions, sums, radicals and matrices',()=>{
 const katex=require('../skin/katex.min.js')
 assert.equal(katex.version,'0.19.1')
 for(const [tex,tag] of [['\\frac{a}{b}','mfrac'],['\\sqrt{x}','msqrt'],['\\sum_{n=1}^N n','munderover'],['\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}','mtable']]){
   const output=katex.renderToString(tex,{displayMode:true,output:'mathml',trust:false})
   assert(output.includes('<'+tag))
   assert(output.includes('application/x-tex'))
 }
})
test('14 unsupported commands and overlong input do not reach the typesetter',()=>{
 const area={replaceChildren(){}}
 for(const bad of ['\\includegraphics{https://example.invalid}','\\href{a}{b}','\\htmlClass{b}{x}','\\def\\oops{a}','\\url{a}']){
   assert(ctx.clipRender(bad,area).includes('外部引用'))
 }
 assert(ctx.clipRender('y'.repeat(6001),area).includes('6,000'))
})
