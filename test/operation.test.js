import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasOperationModes,operationMode,operationChanges,wateringIssue} from '../src/operation.js';
import {controllerAction,controllerModel} from '../src/controller.js';
import {overviewModel} from '../src/overview-model.js';
import {irrigateAction} from '../src/irrigate.js';

const config={main_program_converted:true,irrigation_enabled:true,full_controller:true,direct_valve_control_enabled:true};
test('one-choice commands match v2026.12 without altering observation, supplies or schedules',()=>{
  assert.equal(hasOperationModes(config),true);
  assert.equal(hasOperationModes({full_controller:true}),false);
  assert.deepEqual(operationChanges(config,'off'),{irrigation_enabled:false});
  assert.deepEqual(operationChanges(config,'water'),{irrigation_enabled:true,watering_enabled:true,full_controller:true});
  assert.deepEqual(operationChanges(config,'calculate'),{irrigation_enabled:true,watering_enabled:true,full_controller:false,direct_valve_control_enabled:false});
  assert.equal(operationChanges({},'water'),null);
  assert.equal(operationChanges(config,'invalid'),null);
});
test('calculate-only blocks watering even with inconsistent legacy direct-control flags',()=>{
  for(const [changes,mode,issue] of [[{},'water',null],[{full_controller:false},'calculate','calculateOnly'],[{irrigation_enabled:false},'off','masterOff'],[{watering_enabled:false},'water','calculateOnly']]){
    const system={config:{...config,...changes}};
    assert.equal(operationMode(system.config),mode);
    assert.equal(wateringIssue(system),issue);
    assert.equal(!!irrigateAction({show_irrigate:true,irrigate_entity:'button.run'},{'button.run':{state:'unknown'}},system),!issue);
  }
});
test('supply priming and soaking are busy native runs with a working stop action',()=>{
  for(const stage of ['soaking','starting']){
    const system={config,controller:{live:{[stage]:[{zone_id:3}],programs:[],valves:[],cycle:false}}};
    assert.equal(controllerModel(system).busy,true);
    assert.equal(controllerAction({},system,'controller_stop').service,'stop_watering');
  }
});
test('program schedules replace obsolete trigger dates, including stopped and calculate-only modes',()=>{
  const system={config,info:{next_irrigation_start:'2026-12-01T04:00:00Z',active_start_trigger:'none'},controller:{programs:[{name:'Later',next_start:'2026-12-05T05:00:00Z'},{name:'Early',next_start:'2026-12-04T05:00:00Z'},{next_start:'invalid'}],live:{}}};
  const model=overviewModel({}, {},system,{});
  assert.equal(model.nextStart,'2026-12-04T05:00:00Z');
  assert.equal(model.nextProgram.name,'Early');assert.equal(model.armed,true);
  const calc=overviewModel({}, {},{...system,config:{...config,full_controller:false}},{});
  assert.equal(calc.nextStart,null);assert.equal(calc.status,'calculateOnly');
  assert.equal(overviewModel({}, {},{...system,config:{...config,irrigation_enabled:false}},{}).nextStart,null);
});
