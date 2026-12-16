const helpers = '叼吸管的螃蟹 鹈鹕 骆驼 提桶机器人 抽水站 鲸鱼盟友 巨型吸尘器 超级油轮 水龙卷 第二个太阳 黑洞 外星飞碟 多元宇宙吸管'.split(' ')
const tools = '细吸管 粗吸管 茶匙 汤匙 大汤勺 杯子 啤酒杯 水罐 水桶 大木桶 马桶 浴缸 鱼缸 水塔 油轮 游泳池 一整个湖'.split(' ')
const upgrades = [
  ['belly','橡皮肚子',40], ['power','一口之力',40,.25,3.5],
  ['hold','稳稳握住',10,.5,2.7], ['crit','贪婪大口',10,.5,3.2],
  ['cheeks','仓鼠腮帮',10,6,4], ['speed','运动鞋',24,.3,2.8],
  ['training','特训',25,5,4], ['discount','批发大户',10,20,5]
]
const rooms = [[12,5,3,4],[13,7,3,4],[13,8,4,5],[14,10,5,6],[16,12,5,7],
  [17,13,6,8],[17,15,7,11],[18,15,8,12],[20,15,9,13]]
const levels = [10,25,50,75,100,150,200,250,300,350,400,450,500]
const capacity = l => 5.6*3.5**l*(l>=5?.97:1)
const speed = l => (5.5+4*Math.min(l,12)/(8+Math.min(l,12)))*1.110041**Math.max(0,l-12)
const group = n => n*2**levels.filter(x=>n>=x).length
const fmt = n => n===0?'0':Math.abs(n)>=1e8 || Math.abs(n)<.001?n.toExponential(3):String(+n.toPrecision(5))

function personal(s,walk) {
  const sip = .28*3.2**s.tool*1.25**s.power*s.mult*(1+.02*s.wc)
  const cap = capacity(s.belly)
  // 用平均每口水量估算趟数，至少要喝一口。
  const bites = Math.max(1,cap/(sip*(1+.05*s.crit*(4+2.5*s.cheeks))))
  const cycle = bites/(3+.5*s.hold)+walk+1
  return {rate:cap/cycle*s.active/100,cycle,cap}
}

const perLitre=.0094

function goldProgress(s,income) {
  if(!s.goldOpen || s.bars>=1500) return null
  const ocean=1.335e21*perLitre
  const curve=x=>7*(Math.log10(x)-5.7)+22*Math.sqrt(Math.min(x/ocean,4))
  const earned=s.totalEarned<=10**5.7 ? 0 : Math.min(1500,Math.floor(curve(s.totalEarned)+1e-9))
  const gain=Math.min(1500-s.bars,Math.max(0,earned+s.ingotOffset-s.bars))
  const next=s.bars+gain+1-s.ingotOffset
  let wait=null
  if(income>0 && next<=1500 && s.bars+gain<1500) {
    let low=5.7, high=low+next/7
    for(let i=0;i<60;i++){
      const mid=(low+high)/2
      if(curve(10**mid)>=next) high=mid
      else low=mid
    }
    wait=Math.max(0,10**high-s.totalEarned)/income
  }
  return {gain,boost:1.1**gain,wait}
}

// 仅用于重置重建与跨科技协同评估：按低价优先补齐手动前置科技，并在达到目标产出时立即停步。
function manualBurst(s,before,rate,goal,sale=1) {
  if(!s.active) return null
  const state=Object.assign({},s)
  let wallet=s.money, elapsed=0, cost=0, earned=0, gain=0, best=null
  for(;;){
    let pick=null
    for(const upgrade of manualUpgrades){
      const [key,,max]=upgrade
      if(state[key]>=max || (key==='tool' && !s.toolOpen)) continue
      const price=upgradePrice(upgrade,state[key])*sale
      if(!pick || price<pick.price) pick={key,price}
    }
    if(!pick) break
    const dt=Math.max(0,pick.price-wallet)/((rate+gain)*perLitre)
    elapsed+=dt
    if(best && elapsed>best.seconds*4) break
    earned+=dt*gain*perLitre
    wallet=Math.max(0,wallet-pick.price)
    cost+=pick.price
    state[pick.key]++
    gain=personal(state,s.walk).rate-before.rate
    if(!(gain>0)) continue
    const reached=rate+gain>=goal
    const seconds=elapsed+Math.max(0,cost-earned)/(gain*perLitre)
    const score=Math.log1p(gain/rate)/seconds
    if(!best || score>best.score || (reached && elapsed<best.elapsed)){
      best={key:'manual',target:Object.assign({},state),elapsed,planCost:cost,planEarned:earned,
        planIncome:gain*perLitre,seconds,score}
    }
    if(reached) break
  }
  return best
}

// 重置后按当前策略路线逐步重建，每次行动至少耗时一秒。
function rebuild(s,target,boost) {
  const next=Object.assign({},s,{goldOpen:false,money:0,tool:0,sale:false,
    mult:s.mult*boost,active:s.active||100,crewOpen:true,toolOpen:true,
    walk:s.baseWalk!=null?s.baseWalk:s.walk})
  upgrades.forEach(([key])=>next[key]=0)
  helpers.forEach((_,i)=>next['n'+i]=0)
  const discountUpgrade=upgrades.find(([key])=>key==='discount')
  let time=0, earned=0
  for(let i=0;i<400;i++){
    // 余额充裕时顺手补齐批发大户折扣，还原真实帮手重购成本。
    while(next.discount<discountUpgrade[2]){
      const dp=upgradePrice(discountUpgrade,next.discount)
      if(dp>next.money*.25) break
      next.money-=dp
      next.discount++
    }
    const data=calculate(next,true,false)
    if(data.income>=target*boost && data.income>target) {
      const deficit=Math.max(0,target*time-earned)
      return {time,catchUp:time+deficit/(data.income-target)}
    }
    let best=data.rows.find(row=>s.active || row.key.startsWith('n') || row.key==='training')
    if(s.active){
      const burst=manualBurst(next,personal(next,next.walk),data.rate,target*boost/perLitre)
      if(burst && (!best || burst.score>best.score)) best=burst
    }
    if(!best) return null
    // 接近目标收入时只走首笔，避免为了凑翻倍点而把过冲等待算进重建耗时。
    const overshoot=best.key!=='manual' && best.elapsed>best.wait && data.income+(best.planIncome||0)>=target*boost
    const dt=Math.max(1,overshoot ? best.wait : (best.elapsed ?? best.wait))
    const got=dt*data.income+(overshoot ? 0 : (best.planEarned||0))
    time+=dt
    earned+=got
    next.money=Math.max(0,next.money+got-(overshoot ? best.cost : (best.planCost ?? best.cost)))
    if(best.key==='manual') manualUpgrades.forEach(([key])=>next[key]=best.target[key])
    else if(!overshoot && best.target!=null) next[best.key]=best.target
    else next[best.key]+=best.count
    next.active=s.active
  }
  return null
}

// 逐个买入，每次只用当时的收入等下一笔。已赚到的增量抵扣整条路线的成本。
function helperPlan(baseIncome,money,first,unit,n,end) {
  let wallet=money, price=first, elapsed=0, cost=0, earned=0, extra=0
  let best=null, action=null
  const initial=group(n)
  for(let k=n+1;k<=end;k++){
    if(wallet<price && baseIncome+extra<=0) break
    const wait=wallet>=price ? 0 : (price-wallet)/(baseIncome+extra)
    elapsed+=wait
    earned+=wait*extra
    wallet=Math.max(0,wallet-price)
    cost+=price
    extra=unit*(group(k)-initial)
    if(!action || elapsed===0) action={count:k-n,cost,income:extra,wait:elapsed}
    const seconds=elapsed+Math.max(0,cost-earned)/extra
    const score=(baseIncome>0 ? Math.log1p(extra/baseIncome) : extra/perLitre)/seconds
    if(!best || score>best.score){
      best={action,target:k,elapsed,cost,earned,income:extra,seconds,score}
    }
    price*=1.14
  }
  return best
}

const drinkware=['tool','工具',tools.length-1]
const manualUpgrades=upgrades.filter(([key])=>key!=='training' && key!=='discount' && key!=='speed').concat([drinkware])

function upgradePrice([key,,,base,growth],level) {
  if(key==='belly') return .027*capacity(level)
  if(key==='tool'){
    const k=level+1, a=Math.min(7,k)
    return .5*4**k*1.16**(a*(a-1)/2+(k-a)*6)
  }
  return base*growth**level
}

// 单项手动科技逐级模拟至满级，寻找单位时间相对增幅最高的路线。
function upgradePlan(s,before,rate,sale,upgrade) {
  const [key,name,max]=upgrade
  if(!s.active || s[key]>=max || (key==='tool' && !s.toolOpen)) return null
  const state=Object.assign({},s)
  let wallet=s.money, elapsed=0, cost=0, earned=0, gain=0, action=null, best=null
  for(let k=s[key]+1;k<=max;k++){
    const price=upgradePrice(upgrade,k-1)*sale
    const dt=Math.max(0,price-wallet)/((rate+gain)*perLitre)
    elapsed+=dt
    earned+=dt*gain*perLitre
    wallet=Math.max(0,wallet-price)
    cost+=price
    state[key]=k
    const after=personal(state,s.walk)
    gain=after.rate-before.rate
    if(!(gain>0)) continue
    if(!action || elapsed===0) action={target:k,count:k-s[key],gain,cost,wait:elapsed,after}
    const seconds=elapsed+Math.max(0,cost-earned)/(gain*perLitre)
    const score=Math.log1p(gain/rate)/seconds
    if(!best || score>best.score){
      best={action,target:k,elapsed,seconds,score,gain,cost,earned}
    }
  }
  if(!best) return null
  const {action:act,target,elapsed:el,seconds,score,gain:g,cost:c,earned:e}=best
  const income=act.gain*perLitre
  const label=lvl=>key==='tool'?tools[lvl]:lvl+' 级'
  const title=key==='tool'?'换到'+tools[target]:name+' '+target+' 级'
  const why=target>act.target
    ? '先升到 '+label(act.target)+'，之后够钱继续升。预计 '+fmt(el/60)+' 分钟到 '+label(target)+'。'
    : '每趟 '+fmt(before.cap)+' → '+fmt(act.after.cap)+' 升，耗时 '+fmt(before.cycle)+' → '+fmt(act.after.cycle)+' 秒。'
  return {key,count:act.count,name:title,gain:act.gain,income,cost:act.cost,wait:act.wait,
    payback:act.cost/income,elapsed:el,seconds,score,target,planIncome:g*perLitre,
    planCost:c,planEarned:e,why}
}

function calculate(s,planAhead=true,trimTop=true) {
  const rows = [], notes = []
  const sale = s.sale?.7:1
  const add = (name,price,gain,why,key,count=1) => {
    const cost = price*sale
    const income=gain*perLitre
    if(income>0) rows.push({key,count,name,cost,gain,income,why,payback:cost/income})
  }
  // 悬浮窗使用未升级时的基础往返时间，网页填写的是当前实测时间。
  if(s.baseWalk!=null) s=Object.assign({},s,{walk:s.baseWalk*speed(0)/speed(s.speed)})
  const before = personal(s,s.walk)
  function player(name,price,key) {
    const next = Object.assign({},s); next[key]++
    const after = personal(next,s.walk*speed(s.speed)/speed(next.speed))
    add(name,price,after.rate-before.rate,
      '每趟 '+fmt(before.cap)+' → '+fmt(after.cap)+' 升，耗时 '+fmt(before.cycle)+' → '+fmt(after.cycle)+' 秒。',key)
  }
  if(!planAhead && s.toolOpen && s.tool+1<tools.length) {
    const k=s.tool+1
    player('换用'+tools[k],upgradePrice(drinkware,s.tool),'tool')
  }
  let crew=0
  const full=[], candidates=[]
  if(s.crewOpen) helpers.forEach((name,i)=>{
    const n=s['n'+i]
    const limit=i<4?rooms.slice(0,s.wc+1).reduce((v,r)=>v+r[i],0):Infinity
    if(n>limit) throw Error(name+'超过当前上限 '+limit+'，请核对修复数。')
    const spread=[1,1.6,1.6,.8][i] || 1.12
    const unit=7.5**i*spread*(i<4?1.15:1)*s.mult*(1+.02*s.wc)*(1+.1*s.training)*(s.uptime ? s.uptime[i] : s.work/100)
    crew+=unit*group(n)
    if(n===limit){full.push(name);return}
    const first=.15*25**i*spread*.5**Math.max(0,i-4)*(i>=8?2.5:1)*1.14**n*(1-.03*s.discount)
    const milestone=levels.find(x=>x>n)
    if(!planAhead){
      add(name,first,unit*(group(n+1)-group(n)),'','n'+i)
      return
    }
    if(unit>0) candidates.push({name,i,n,unit,first:first*sale,
      end:milestone<=limit ? milestone : n+1})
  })
  for(const upgrade of upgrades) {
    const [key,name,max]=upgrade
    const l=s[key]
    if(l>=max) continue
    const price=upgradePrice(upgrade,l)
    if(key==='training') add('特训 '+(l+1)+' 级',price,crew/(10+l),'所有帮手共享加成，基础产出倍率从 '+fmt(1+l*.1)+' 提到 '+fmt(1.1+l*.1)+'。',key)
    else if(key==='discount'){
      if(s.crewOpen) notes.push('批发大户升一级花 '+fmt(price*sale)+'。按当前折扣，之后计划买的帮手总价超过 '+fmt(price*sale*(1-.03*l)/.03)+' 才划算。')
    } else if(key!=='speed' && !planAhead) player(name+' '+(l+1)+' 级',price,key)
  }
  if(s.wc<8) notes.unshift((full.length?full.join('、')+'已满。':'')+'下一座厕所需 '+(6+s.wc)+' 根原木，可增加岸上名额，全局倍率再加 0.02。')
  const rate=before.rate+crew
  const reachable=[]
  for(const row of rows){
    const gap=Math.max(0,row.cost-s.money)
    if(gap>0 && rate<=0) continue
    row.wait=gap>0 ? gap/(rate*perLitre) : 0
    row.seconds=row.wait+row.payback
    // 比较单位时间内的产出增长倍数。零产出开局用绝对增量。
    row.score=(rate>0 ? Math.log1p(row.gain/rate) : row.gain)/row.seconds
    if(Number.isFinite(row.seconds) && row.score>0) reachable.push(row)
  }
  const income=rate*perLitre
  if(planAhead){
    const solo=new Map()
    for(const upgrade of manualUpgrades){
      const plan=upgradePlan(s,before,rate,sale,upgrade)
      if(plan) solo.set(upgrade[0],plan)
    }
    // 当多科技协同路线的回报高于单项科技时，把协同路线中各项科技各自独立提权出榜。
    const burst=trimTop ? manualBurst(s,before,rate,Infinity,sale) : null
    if(burst){
      const needed=manualUpgrades.filter(([key])=>burst.target[key]>s[key])
      const maxSolo=Math.max(0,...needed.map(([key])=>solo.get(key)?.score||0))
      if(needed.length>1 && burst.score>maxSolo){
        const treeIncome=burst.planIncome
        needed.forEach((upgrade,idx)=>{
          const [key,name]=upgrade
          const targetLvl=burst.target[key]
          const firstCost=upgradePrice(upgrade,s[key])*sale
          const wait=firstCost<=s.money ? 0 : (income>0 ? (firstCost-s.money)/income : Infinity)
          const title=key==='tool'?'换到'+tools[targetLvl]:name+' '+targetLvl+' 级'
          // 保持游戏商店顺序，避免同分抖动。
          const score=burst.score*(1-idx*1e-6)
          solo.set(key,{key,count:targetLvl-s[key],name:title,gain:treeIncome/perLitre,
            income:treeIncome,cost:firstCost,wait,payback:burst.seconds,elapsed:burst.elapsed,
            seconds:burst.seconds,score,target:targetLvl,planIncome:treeIncome,
            planCost:burst.planCost,planEarned:burst.planEarned,synergy:true,
            why:'手动科技协同路线（共 '+needed.length+' 项），升齐后总增产 +'+fmt(treeIncome/perLitre)+' 升/秒，约 '+fmt(burst.seconds)+' 秒回本。'})
        })
      }
    }
    for(const plan of solo.values()) reachable.push(plan)
  }
  let bestHelper=null
  for(const c of candidates){
    const {name,i,n,unit,first,end}=c
    const plan=helperPlan(income,s.money,first,unit*perLitre,n,end)
    if(!plan || !Number.isFinite(plan.seconds) || !(plan.score>0)) continue
    const action=plan.action
    const count=action.count
    const totalCount=plan.target-n
    const why=plan.target>n+count
      ? '先买 '+count+' 个，之后够钱就买。预计 '+fmt(plan.elapsed/60)+' 分钟达到 '+plan.target+' 个。'
      : '数量 '+n+' → '+(n+count)+'。'
    const row=Object.assign({},action,{key:'n'+i,name:name+' × '+totalCount,
      gain:action.income/perLitre,payback:action.cost/action.income,
      seconds:plan.seconds,score:plan.score,target:plan.target,elapsed:plan.elapsed,
      planIncome:plan.income,planCost:plan.cost,planEarned:plan.earned,
      why:why+(levels.includes(plan.target)?'届时整组产出翻倍。':'')})
    reachable.push(row)
    if(!bestHelper || row.score>bestHelper.row.score) bestHelper={c,row}
  }
  const discountUpgrade=upgrades.find(([key])=>key==='discount')
  if(planAhead && s.crewOpen && bestHelper && s.discount<discountUpgrade[2]){
    const {c,row:baseRow}=bestHelper
    const baseFactor=1-.03*s.discount
    let wallet=s.money, dWait=0, dCost=0, action=null, bestDisc=null
    for(let k=s.discount+1;k<=discountUpgrade[2];k++){
      const price=upgradePrice(discountUpgrade,k-1)*sale
      if(wallet<price && income<=0) break
      const dt=wallet>=price ? 0 : (price-wallet)/income
      dWait+=dt
      wallet=Math.max(0,wallet-price)
      dCost+=price
      if(!action || dWait===0) action={target:k,count:k-s.discount,cost:dCost,wait:dWait}
      const factor=(1-.03*k)/baseFactor
      const plan=helperPlan(income,wallet,c.first*factor,c.unit*perLitre,c.n,c.end)
      if(!plan) continue
      const totalElapsed=dWait+plan.elapsed
      const totalCost=dCost+plan.cost
      const seconds=totalElapsed+Math.max(0,totalCost-plan.earned)/plan.income
      const score=(income>0 ? Math.log1p(plan.income/income) : plan.income/perLitre)/seconds
      if(score>baseRow.score && (!bestDisc || score>bestDisc.score)){
        const saved=baseRow.planCost*(1-factor)-dCost
        bestDisc={key:'discount',count:action.count,name:'批发大户 '+k+' 级',
          cost:action.cost,wait:action.wait,elapsed:dWait,seconds,score,target:k,
          income:0,gain:0,payback:seconds,discountGain:3*(k-s.discount),
          planIncome:0,planCost:dCost,planEarned:0,
          why:'帮手全线降价 '+Math.round(3*s.discount)+'% → '+Math.round(3*k)+
            '%，仅搭配'+c.name+'路线即可净省 '+fmt(Math.max(0,saved))+'。'}
      }
    }
    if(bestDisc) reachable.push(bestDisc)
  }
  const gold=goldProgress(s,income)
  if(gold && income>0) {
    // 同一轮只能熔炼一次，立即熔炼和多等一块只保留得分较高的方案。
    let best=null
    for(const extra of [0,1]){
      const count=gold.gain+extra
      const wait=extra ? gold.wait : 0
      if(!count || wait===null) continue
      const boost=1.1**count
      const recovery=rebuild(s,income,boost)
      if(!recovery) continue
      const seconds=wait+recovery.catchUp
      const score=Math.log(boost)/seconds
      if(Number.isFinite(score) && score>0 && (!best || score>best.score)){
        best={key:'melt',name:'熔炼金块 × '+count,count,wait,boost,recovery,seconds,score}
      }
    }
    if(best) reachable.push(best)
  }
  reachable.sort((a,b)=>b.score-a.score || a.seconds-b.seconds)
  // 若首推项为多步购买，前瞻模拟每买一步后是否仍稳居第一，被其他项反超时截断显示数量。
  const top=reachable[0]
  if(planAhead && trimTop && top && !top.synergy && top.target!=null && (top.key.startsWith('n') || manualUpgrades.some(([k])=>k===top.key))){
    const isHelper=top.key.startsWith('n')
    const start=s[top.key], total=top.target-start
    if(total>1){
      const helperIdx=isHelper?Number(top.key.slice(1)):-1
      const c=isHelper?candidates.find(x=>x.i===helperIdx):null
      const up=!isHelper?manualUpgrades.find(([k])=>k===top.key):null
      let wallet=s.money, price=isHelper?c.first:0, streak=total
      let nextTop=null
      const sim=Object.assign({},s,{goldOpen:false})
      for(let step=1;step<total;step++){
        const p=isHelper?price:upgradePrice(up,start+step-1)*sale
        wallet=Math.max(0,wallet-p)
        if(isHelper) price*=1.14
        sim[top.key]=start+step
        sim.money=wallet
        const after=calculate(sim,true,false).rows[0]
        if(after && after.key!==top.key){
          streak=step
          nextTop=after.name
          break
        }
      }
      if(streak<total){
        const endLevel=start+streak
        if(isHelper){
          top.name=helpers[helperIdx]+' × '+streak
          top.planIncome=c.unit*perLitre*(group(endLevel)-group(start))
          top.why='先买 '+streak+' 个（共 '+endLevel+' 个），之后优先买 '+nextTop+'。'
        }else{
          top.name=top.key==='tool'?'换到'+tools[endLevel]:up[1]+' '+endLevel+' 级'
          const simState=Object.assign({},s,{[top.key]:endLevel})
          top.planIncome=(personal(simState,s.walk).rate-before.rate)*perLitre
          top.why='先升到 '+(top.key==='tool'?tools[endLevel]:endLevel+' 级')+'，之后优先买 '+nextTop+'。'
        }
        top.target=endLevel
        top.count=Math.min(top.count,streak)
      }
    }
  }
  return {rows:reachable,notes,rate,income,gold}
}



