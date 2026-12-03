import {test,expect} from '@playwright/test';
async function setup(page){
  await page.goto('/demo/overview.html');
  await page.evaluate(async()=>{
    const card=document.querySelector('irrigation-overview-card');
    Object.assign(window.overviewData[0].config,{main_program_converted:true,irrigation_enabled:true,full_controller:false,direct_valve_control_enabled:false});
    window.overviewData[0].programs_state={programs:[{program_id:'main',name:'Morning roses',next_start:'2026-12-04T05:00:00Z'}],live:{programs:[],valves:[],soaking:[],starting:[],cycle:false,paused:false}};
    card.setConfig({type:'custom:irrigation-overview-card',language:'de',show_irrigate:true});
    await card._systemReader.refresh();
  });
  return page.locator('irrigation-overview-card').first();
}
for(const width of [390,1280])test(`one-choice controls preserve native semantics at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:950});
  const card=await setup(page);
  await expect(card.locator('#operation_mode')).toHaveValue('calculate');
  await expect(card.locator('#native_control')).toHaveCount(0);
  await expect(card.locator('#irrigation_enabled_entity')).toHaveCount(0);
  await expect(card.locator('.system-status')).toContainText('Nur Berechnung');
  await expect(card.locator('#calculate_entity')).toBeEnabled();
  await expect(card.locator('#irrigate_entity')).toBeDisabled();
  page.once('dialog',d=>d.dismiss());await card.locator('#operation_mode').selectOption('water');
  expect(await page.evaluate(()=>window.overviewApiCalls)).toEqual([]);
  await expect(card.locator('#operation_mode')).toHaveValue('calculate');
  page.once('dialog',d=>d.accept());await card.locator('#operation_mode').selectOption('water');
  await expect(card.locator('#operation_mode')).toHaveValue('water');
  await expect(card.locator('.plan-note')).toHaveText('Morning roses');
  expect(await page.evaluate(()=>window.overviewApiCalls.at(-1).data)).toEqual({irrigation_enabled:true,watering_enabled:true,full_controller:true});
  page.once('dialog',d=>d.accept());await card.locator('#operation_mode').selectOption('off');
  await expect(card.locator('#calculate_entity')).toBeDisabled();
  expect(await page.evaluate(()=>window.overviewApiCalls.at(-1).data)).toEqual({irrigation_enabled:false});
  expect(await page.evaluate(()=>window.overviewCalls)).toEqual([]);
  await card.evaluate(c=>c.setConfig({...c._config,show_actions:false}));
  await expect(card.locator('#operation_mode')).toBeDisabled();
  await card.screenshot({path:`test-results/operation-${width}.png`});
});
test('failed mode writes retain the actual setting and show the error',async({page})=>{
  const card=await setup(page);
  await card.evaluate(c=>{c._hass.callApi=async()=>{throw Error('offline');};});
  page.once('dialog',d=>d.accept());await card.locator('#operation_mode').selectOption('water');
  await expect(card.locator('#operation_mode')).toHaveValue('calculate');
  await expect(card.getByRole('alert')).toContainText('offline');
});
