const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const {helperPlan,calculate,base} = vm.runInNewContext(fs.readFileSync('engine.js','utf8')+`
;({helperPlan,calculate,base:Object.fromEntries([...upgrades.map(([id])=>[id,0]),...helpers.map((_,i)=>['n'+i,0])])})`)
const state={...base,money:0,wc:0,mult:1,walk:12,tool:0,active:100,work:100,crewOpen:1,toolOpen:1}
const crab=s=>calculate({...state,...s}).rows.find(x=>x.key==='n0')
assert.equal(crab({}).cost,.15)
assert.ok(crab({}).name.startsWith('叼吸管的螃蟹 × '))
assert.equal(crab({money:.15}).wait,0)
assert.ok(Math.abs(crab({n0:9}).gain-11*1.15)<1e-9)
assert.equal(crab({n0:12}),undefined)
assert.throws(()=>crab({n0:13}),/超过/)
assert.ok(crab({n0:12,wc:1}))
assert.equal(crab({sale:1}).cost,.15*.7)
assert.equal(calculate({...state,active:0,crewOpen:0}).rows.length,0)
assert.equal(calculate({...state,crewOpen:0},false).rows.find(x=>x.name.includes('粗吸管')).cost,2)
const rows=calculate({...state,n0:8}).rows
assert.ok(rows.every((x,i)=>x.seconds>0&&(!i||x.score<=rows[i-1].score)))
assert.equal(rows.filter(r=>r.key==='n0').length,1)
assert.equal(rows.find(r=>r.key==='n0').target,10)
const pair=calculate({...state,n0:8,money:2}).rows.find(r=>r.key==='n0')
assert.equal(pair.count,2)
assert.ok(Math.abs(pair.cost-.15*(1.14**8+1.14**9))<1e-9)


const uptime=Array(13).fill(1)
uptime[0]=.5
assert.equal(crab({uptime}).gain,crab({}).gain/2)

const mixed=calculate({...state,money:.15})
assert.equal(crab({money:.15}).wait,0)
const route=helperPlan(8,700,570,1.2,2,10)
assert.equal(route.target,10)
assert.deepEqual([route.action.count,route.action.wait,route.action.cost,route.action.income],[1,0,570,1.2])
assert.ok(route.elapsed<(route.cost-700)/8)
assert.ok(route.seconds<route.elapsed+route.cost/route.income)
assert.equal(route.score,Math.log1p(route.income/8)/route.seconds)
assert.ok(Math.abs(helperPlan(10,0,100,2,8,10).elapsed-(10+114/12))<1e-8)
assert.equal(helperPlan(0,0,100,2,8,10),null)
assert.ok(mixed.rows.some(r=>r.wait>0) && mixed.rows.some(r=>r.wait===0))
assert.equal(calculate({...state,active:0}).rows.length,0)
assert.ok(calculate({...state,active:0,money:.15}).rows.some(r=>r.wait===0))

const goldState={...state,goldOpen:true,bars:0,ingotOffset:0,totalEarned:1e6}
const gold=calculate(goldState).gold
assert.equal(gold.gain,2)
assert.ok(Math.abs(gold.boost-1.21)<1e-9)
const melts=s=>calculate(s).rows.filter(r=>r.key==='melt')
const [melt]=melts(goldState)
assert.equal(melts(goldState).length,1)
assert.ok(melt.recovery.catchUp>=melt.recovery.time)
assert.equal(melt.seconds,melt.wait+melt.recovery.catchUp)
assert.equal(melt.score,Math.log(melt.boost)/melt.seconds)
assert.equal(melts({...goldState,goldOpen:false}).length,0)
assert.equal(melts({...goldState,bars:1500}).length,0)
assert.equal(calculate({...goldState,bars:2}).gold.gain,0)
assert.equal(calculate({...goldState,bars:1500}).gold,null)
assert.equal(calculate({...goldState,bars:1499,ingotOffset:1499}).gold.gain,1)
assert.equal(calculate({...goldState,active:0}).gold.wait,null)
assert.equal(calculate({...goldState,totalEarned:1.335e21*.0094}).gold.gain,115)
const threshold=goldState.totalEarned+gold.wait*calculate(goldState).income
assert.equal(calculate({...goldState,totalEarned:threshold*1.00001}).gold.gain,3)
assert.equal(calculate({...goldState,totalEarned:threshold*.99999}).gold.gain,2)
const [later]=melts({...goldState,bars:2,totalEarned:threshold*.99999})
assert.ok(later.wait>0 && later.count===1)
assert.equal(melts({...goldState,bars:1499,ingotOffset:1499})[0].wait,0)
// 手动科技各自独立按多级路线计算，不合并为手动组，且不推荐运动鞋。
const mid={...state,belly:20,power:20,tool:12,hold:10,crit:10,cheeks:10,n10:4,training:15,money:5e11,mult:50,baseWalk:12}
const midRows=calculate(mid).rows
assert.ok(!midRows.some(r=>r.key==='manual' || r.key==='speed'))
assert.ok(['belly','power','tool'].every(k=>midRows.some(r=>r.key===k)))
assert.ok(!calculate({...mid,active:0}).rows.some(r=>['belly','power','tool'].includes(r.key)))
assert.ok(!calculate({...mid,toolOpen:false}).rows.some(r=>r.key==='tool'))
assert.equal(calculate({...state,belly:40,hold:10,crit:10,cheeks:10,power:40,tool:16,crewOpen:0}).rows.length,0)
assert.equal(calculate({...state,belly:40,hold:10,crit:10,cheeks:10,power:40,tool:16,crewOpen:0},false).rows.length,0)
const fast={...state,baseWalk:12,belly:4,tool:6,speed:10}
assert.ok(calculate(fast).income>calculate({...fast,speed:0}).income)
const multi=calculate({...mid,money:1e15,crewOpen:0,toolOpen:0,power:40}).rows.find(r=>r.key==='belly')
assert.ok(multi.count>1 && multi.wait===0 && multi.name==='橡皮肚子 '+multi.target+' 级')
const lateGold={...mid,goldOpen:true,bars:40,ingotOffset:0,totalEarned:1e13}
assert.ok(melts(lateGold)[0].recovery.time<melts({...lateGold,active:0})[0].recovery.time)
// 批发大户在能让最优帮手路线净省钱时应进入推荐并排在该帮手前。
const discState={...state,money:1e6,n4:2,training:10,discount:4,mult:50,active:0}
const discRows=calculate(discState).rows
assert.equal(discRows[0].key,'discount')
assert.ok(discRows[0].discountGain>=3 && discRows[0].cost<discState.money)
// 第一名多步购买若中途会被其他项反超，应截断为反超前的连续购买数。
const sunSplit={...state,money:5e11,n9:0,training:13,discount:10,mult:300,active:0,wc:8}
const topSun=calculate(sunSplit).rows[0]
assert.ok(topSun.key.startsWith('n') && topSun.target<10 && topSun.why.includes('之后优先买'))
// 零手动+高帮手时，手动科技应各自独立提权排到帮手前，且不出现打包的 manual 项。
const zeroManual={...state,n9:10,n10:2,money:2e12,mult:200,training:15,discount:10,wc:8,walk:4.5}
const zmRows=calculate(zeroManual).rows
assert.ok(!zmRows.some(r=>r.key==='manual'))
assert.ok(['belly','power','tool'].includes(zmRows[0].key))
assert.ok(zmRows.findIndex(r=>r.key==='belly')<zmRows.findIndex(r=>r.key==='n10'))
console.log('策略检查通过')
