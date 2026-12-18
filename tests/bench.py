"""Controlled comparison. Same browser, same generated 18-turn history, same styling."""
from view import *
import statistics,json
def compare(p):
 p.evaluate("()=>openThread('test0')")
 p.wait_for_selector('.bubble.assistant .codeBox')
 raw=("## 工作记录\n\n"+"这是一段用于测量历史对话加载的内容。\n"*50+"\n```python\n"+"print('hello')\n"*45+"```\n")
 code="""({text,all})=>{
    const rows=Array.from({length:18},(_,i)=>[{role:'user',text:'测试 '+i},{role:'assistant',text:text+i}]).flat();
    clearTimeline();
    const before=timeline.offsetHeight;
    const t=performance.now();
    if(all){
      let f=document.createDocumentFragment();
      for(let m of rows)f.append(row(m));
      timeline.replaceChildren(f);bottom()
    }else insertPage({messages:rows});
    const height=historyPane.scrollHeight;
    const cost=performance.now()-t;
    return {ms:Math.round(cost*10)/10,dom:timeline.getElementsByTagName('*').length}
 }"""
 trials={0:[],1:[]}
 for j in range(9):
  for all in [j%2,(j+1)%2]:
    result=p.evaluate(code,{'text':raw,'all':all})
    if j>1:trials[all].append(result)
    p.wait_for_timeout(70)
 report={'turns':18,'pairs':7,'viewport':p.viewport_size,'rows':{}}
 for i,title in ((1,'eager'),(0,'deferred')):
   group=trials[i]
   report['rows'][title]={'medianMs':statistics.median(v['ms'] for v in group),'elements':statistics.median(v['dom'] for v in group),'times':[v['ms'] for v in group]}
 p.evaluate('home()')
 p.mouse.move(841,327)
 p.wait_for_timeout(1450)
 x=p.evaluate("Optics.frames");p.wait_for_timeout(1500);y=p.evaluate("Optics.frames")
 report['idle1.5sFrames']=y-x
 print(json.dumps(report,ensure_ascii=False))
 (root/'lab/bench-result.json').write_text(json.dumps(report,indent=2))
 assert y==x and report['rows']['deferred']['elements']<report['rows']['eager']['elements']
if __name__=='__main__':
 with sync_playwright() as api:
  b=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
  p=start(b,1320,800);compare(p);b.close()
