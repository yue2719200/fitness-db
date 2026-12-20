import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {importNutrition,fillNutrition,readNutrition,saveNutrition,mealBreakdown} from './nutrition.mjs';

test('钠按克换算，配方不符留缺，未匹配时不计为零',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sodium-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const csv=path.join(dir,'health_metrics.csv');
  const date='2025-06-10';
  const records=[{name:'示例包装食品',amount:100,unit:'g',ntr:{cal:300}}];
  const sync=()=>importNutrition(csv,[{date,item_count:1,foods:{records}}]).days[date].auto.sodium;
  assert.equal(sync().value,500);
  records[0].ntr.cal=400;
  assert.equal(sync().value,null);
  records[0]={name:'熟蛋清',amount:115,unit:'g'};
  assert.equal(sync().value,196);
});

test('营养小计、零值、人工优先、并发冲突和复盘失效',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nutrition-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const csv=path.join(dir,'health_metrics.csv');
  const date='2025-06-11';
  const records=[{name:'洋葱',amount:100,unit:'g',ntr:{fiber:0}},{name:'外卖',amount:1,unit:'份'}];
  const sync=()=>importNutrition(csv,[{date,item_count:2,foods:{records}}]).days[date];
  assert.equal(sync().auto.fiber.value,1.7);
  assert.equal(sync().auto.sodium.source,'部分小计');
  const changes={fiber:{source:'手填',value:0}};
  saveNutrition(csv,{date,version:1,changes});
  assert.throws(()=>saveNutrition(csv,{date,version:1,changes}));
  const estimated={source:'估算',value:123,note:'测试用'};
  assert.deepEqual(fillNutrition(csv,date,{fiber:estimated,sodium:estimated}),['sodium']);
  assert.equal(sync().manual.sodium.value,123);
  records[0].amount=150;
  assert.equal(sync().manual.sodium,undefined);
  assert.equal(readNutrition(csv).days[date].manual.fiber.value,0);
});

test('餐次明细分别估算纤维与钠，覆盖不足时标记 partial',()=>{
  const breakdown=mealBreakdown({
    confirmedMeals:{
      morning:{
        items:[
          {name:'洋葱',amount:100,unit:'g'},
          {name:'熟蛋清',amount:115,unit:'g'},
          {name:'示例包装食品',amount:1,unit:'份'}
        ],
        totals:{cal:600,protein:30}
      }
    }
  });
  assert.equal(breakdown.morning.fiber,1.7);
  assert.equal(breakdown.morning.fiberMatched,2);
  assert.equal(breakdown.morning.fiberPartial,true);
  assert.equal(breakdown.morning.sodium,200);
  assert.equal(breakdown.morning.sodiumMatched,2);
  assert.equal(breakdown.morning.sodiumPartial,true);
  assert.equal(mealBreakdown({confirmedMeals:{}}),null);
});
