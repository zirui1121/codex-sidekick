from view import *
def run(page):
 p=page
 p.set_default_timeout(4500)
 errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 shot(p,'app');p.click('#draft');p.keyboard.insert_text("请帮我整理今天的学习笔记，列出还需要复习的部分。");p.wait_for_timeout(160)
 assert p.is_visible('#cursor')
 shot(p,'type')
 p.click('#model');shot(p,'models')
 p.locator('.option').last.click();assert 'Sol' in p.locator('#model span').inner_text()
 p.click('#quickPeriod button[data-key="30"]');assert '30' in p.locator('#quickData').inner_text()
 p.click('#usageNav');shot(p,'details')
 p.click('#statsPage button[data-key="models"]');shot(p,'modelstats')
 p.click('#statsPage button[data-key="threads"]')
 p.fill('#queryText','缓存命中率');assert p.locator('button.listRow').count()==1
 p.click('button.listRow');assert p.is_visible('#modal')
 p.click('#jump');p.wait_for_selector('.bubble.assistant');shot(p,'read')
 p.click('#openStyle');shot(p,'styling')
 p.click('[data-opt="simple"]');assert 'simple' in p.locator('html').get_attribute('class')
 p.click('[data-opt="simple"]');p.click('#defaults');p.click('#dismiss')
 p.click('#homeNav');assert '请帮我' in p.input_value('#draft')
 p.click('#findNav');p.fill('#search','星图');assert p.locator('.searchResults button').count()==1
 p.keyboard.press('Escape')
 p.click('#attach');p.wait_for_selector('.chip')
 p.click('#send');p.wait_for_selector('#liveMessage')
 p.evaluate("()=>{for(let chunk of ['本轮','内容'])feed({event:'delta',data:{id:'new-session',turn:'turn1',text:chunk,item:'a'}})}")
 p.wait_for_timeout(200)
 assert '本轮内容' in p.locator('#liveMessage').inner_text()
 p.evaluate("()=>feed({event:'done',data:{id:'new-session',turn:'turn1',status:'completed'}})")
 p.wait_for_timeout(180);assert not p.is_visible('#liveMessage')
 p.click('#homeNav')
 assert p.input_value('#draft')==''
 p.mouse.move(300,200);p.wait_for_timeout(1200);a=p.evaluate('Optics.frames');p.wait_for_timeout(850);b=p.evaluate('Optics.frames')
 print('idle',a,b,errors);assert a==b;assert not errors
if __name__=='__main__':
 with sync_playwright() as api:
  br=api.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
  p=start(br,w=1360,h=840)
  run(p);br.close()
