import { test, expect } from '@playwright/test';
import { stubTauri } from './tauri-stub';
import { readDocument, copyFresh, intersection } from './parity-checks';
// Guards: review:断言等价于子串，没有区分度
// （本文件自测 parity-checks 断言辅助的区分度：剪贴板副本必须新鲜、CSS 可见但被裁剪的元素必须判为不可达。
//  这两个辅助被约 60 个 spec 引用，辅助失去区分度时它们会一起假绿。）

test('反例：真实doc突变不会被旧clipboard或恢复后的内容掩盖',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const text='# 合成只读反例\n\n正文。';
  await stubTauri(page,{entries:[{path:'test.md',kind:'file',size:10,mtime_ms:0}],files:{'test.md':text}});
  await page.goto('/');await page.locator('.ft-row[title="test.md"]').click();await page.locator('.cm-content').click();
  expect(await copyFresh(page,'guard-initial')).toBe(text);
  await page.locator('.cm-content').evaluate(el=>{
    const view=(el as any).cmTile.root.view;
    view.dispatch({changes:{from:0,to:view.state.doc.length,insert:'CONTROLLED_VIOLATION'}});
  });
  expect(await readDocument(page)).not.toBe(text);
  expect(await readDocument(page)).toBe('CONTROLLED_VIOLATION');
  await page.evaluate(()=>document.addEventListener('copy',event=>{event.preventDefault();event.stopImmediatePropagation();},true));
  await expect(copyFresh(page,'guard-copy-blocked')).rejects.toThrow();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('guard-copy-blocked');
});

test('反例：CSS可见但被滚动区域裁剪的末项不可达',async({page})=>{
  await page.setContent('<div id="host" style="height:40px;width:100px;overflow:hidden"><div style="height:200px"></div><button id="last">末项</button></div>');
  const last=page.locator('#last');
  await expect(last).toBeVisible();
  expect(await intersection(last,'#host')).toBe(false);
  await page.locator('#host').evaluate(el=>el.scrollTop=el.scrollHeight);
  expect(await intersection(last,'#host')).toBe(true);
  await last.click();
});
