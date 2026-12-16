import runpy
from pathlib import Path
from PySide6.QtWidgets import QApplication
from memory import Game

ui = runpy.run_path(str(Path(__file__).with_name('overlay.pyw')))
money=ui['money']
assert money(149400000)=='$149.4M'
assert money(1190000000)=='$1.19B'
assert money(999999999)=='$1B'

if __name__ == '__main__':
    app = QApplication(['check', '-platform', 'offscreen'])
    panel = ui['Panel']()
    game = Game()
    state = game.snapshot(game.locate())
    game.close()
    panel.show()
    panel.update_state(state)
    app.processEvents()
    for idle in (True,False):
        panel.idle.setChecked(idle)
        app.processEvents()
        assert panel.rows and panel.ratios[0] == 1
        assert len(set(r['key'] for r in panel.rows))==len(panel.rows)
        assert panel.ratios == sorted(panel.ratios, reverse=True)
        print(len(panel.rows), panel.items.viewport().height(),panel.items.sizeHintForRow(0))
        i=next(i for i,r in enumerate(panel.rows) if r['key'] not in ('melt','discount'))
        panel.items.setCurrentRow(i)
        assert panel.reason.isHidden()
        panel.toggle_detail(panel.items.currentItem())
        assert '/s → ' in panel.reason.text()
        assert panel.rows[i]['why'] in panel.reason.text()
        panel.toggle_detail(panel.items.currentItem())
    sample=dict(state,goldOpen=False,money=5e11,mult=50,toolOpen=True,tool=12,
                belly=20,power=20,hold=10,crit=10,cheeks=10,speed=0,training=15)
    sample.update({'n'+str(i):4 if i==10 else 0 for i in range(13)})
    panel.update_state(sample)
    keys=[r['key'] for r in panel.rows]
    assert 'manual' not in keys and 'speed' not in keys
    assert any(k in keys for k in ('belly','power','tool'))
    panel.toggle_detail(panel.items.item(0))
    assert panel.reason.height()>=panel.reason.heightForWidth(panel.reason.width())
    panel.idle.setChecked(True)
    assert not any(r['key'] in ('belly','power','tool','hold','crit','cheeks') for r in panel.rows)
    fixture=dict(state,goldOpen=True,totalEarned=1e15,ingotOffset=0,bars=0,
                 mult=1,training=0,discount=0,money=0,uptime=[1]*13)
    fixture.update({'n'+str(i):int(i==0) for i in range(13)})
    panel.update_state(fixture)
    assert len(panel.rows)>10 and panel.items.height()==43*5
    i=next(i for i,r in enumerate(panel.rows) if r['key']=='melt')
    panel.toggle_detail(panel.items.item(i))
    assert '追平' in panel.reason.text()
    panel.update_state(dict(fixture,goldOpen=False))
    assert not any(r['key']=='melt' for r in panel.rows)
    state=dict(state,goldOpen=False)
    panel.update_state(dict(state,money=0))
    assert panel.rows and all(r['wait']>0 for r in panel.rows)
    panel.update_state(dict(state,money=1e45))
    assert all(r['wait']==0 for r in panel.rows)
    panel.idle.click()
    panel.fold.click()
    assert len(panel.rows)<=1
    panel.fold.click()
    # 验证等待时间按最近几秒实测收入计算，与挂机复选框无关。
    now_t = ui['time'].monotonic()
    s_wait = dict(state, goldOpen=False, money=0)
    panel.samples = [(now_t - 5.0, s_wait['totalEarned'] - 5e12)]
    panel.update_state(s_wait)
    panel.idle.setChecked(False)
    k_wait = next(r['key'] for r in panel.rows if r['key'].startswith('n'))
    w_active = next(r['wait'] for r in panel.rows if r['key'] == k_wait)
    panel.idle.setChecked(True)
    w_idle = next(r['wait'] for r in panel.rows if r['key'] == k_wait)
    assert abs(w_active - w_idle) < 1e-6 and w_active > 0
    panel.update_state('等待游戏')
    assert not panel.items.count()

