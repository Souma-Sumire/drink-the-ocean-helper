import sys
import time
from pathlib import Path
from PySide6.QtCore import Qt, QSize, QRect, QRectF, QThread, Signal, QLockFile, QDir
from PySide6.QtWidgets import (QApplication, QWidget, QLabel, QVBoxLayout,
                               QHBoxLayout, QPushButton, QCheckBox, QListWidget, QStyledItemDelegate, QStyle)
from PySide6.QtGui import QColor, QFont, QPainter
from PySide6.QtQml import QJSEngine
from memory import Game


class Reader(QThread):
    changed = Signal(object)

    def run(self):
        while not self.isInterruptionRequested():
            game = None
            try:
                game = Game()
                addr = game.locate()
                while not self.isInterruptionRequested():
                    self.changed.emit(game.snapshot(addr))
                    self.msleep(800)
            except (ValueError,RuntimeError,OSError) as exc:
                self.changed.emit(str(exc))
                for _ in range(30):
                    if self.isInterruptionRequested():
                        return
                    self.msleep(100)
            finally:
                if game:
                    game.close()


def number(x):
    for scale,suffix in [(1e12,'万亿'),(1e8,'亿'),(1e4,'万')]:
        if x>=scale:
            return f'{x/scale:.4g}'+suffix
    return f'{x:.4g}'


def money(x):
    for unit in ('', 'K', 'M', 'B', 'T', 'Qa', 'Qi'):
        if x < 999.95:
            digits = 1 if x >= 100 else 2 if x >= 10 else 3
            value = f'{x:.{digits}f}'.rstrip('0').rstrip('.') if x >= .001 else f'{x:.2g}'
            return '$'+value+unit
        x /= 1000
    return f'${x*1e21:.2e}'


def duration(x):
    if x == float('inf'):
        return '—'
    if x<60:
        return f'{x:.1f} 秒'
    if x<3600:
        return f'{x/60:.1f} 分'
    return f'{x/3600:.1f} 小时' if x<86400 else f'{x/86400:.1f} 天'


def metric(row):
    if row['key']=='melt':
        return '永久 +'+number((row['boost']-1)*100)+'%'
    if row['key']=='discount':
        return '帮手 -'+str(int(row['discountGain']))+'%'
    return '+'+money(row.get('planIncome') or row['income'])+'/s'


class Bars(QStyledItemDelegate):
    def sizeHint(self, option, index):
        return QSize(0, 43)

    def paint(self, painter, option, index):
        panel = self.parent().window()
        i = index.row()
        if i >= len(panel.rows):
            return
        row = panel.rows[i]
        painter.save()
        painter.setRenderHint(QPainter.Antialiasing)
        painter.translate(option.rect.topLeft())
        w = option.rect.width()
        highlighted = bool(option.state & QStyle.State_MouseOver) or (
            option.state & QStyle.State_Selected and (panel.detail or self.parent().hasFocus()))
        painter.setPen(Qt.NoPen)
        if highlighted:
            painter.setBrush(QColor('#223444'))
            painter.drawRoundedRect(QRectF(0,0,w,43),8,8)
        first = i == 0
        color = '#89ead4' if first else '#d1dae2'
        right = Qt.AlignRight | Qt.AlignVCenter
        left = Qt.AlignLeft | Qt.AlignVCenter
        def label(value, rect, align, ink, font):
            painter.setFont(font)
            painter.setPen(QColor(ink))
            painter.drawText(rect,align,value)

        label(row['name'],QRect(8,2,w-108,26),left,color,panel.title_font if first else panel.name_font)
        label(metric(row),QRect(0,2,w-8,26),right,color,panel.value_font)
        width=w-94
        waiting = row['wait']>0
        action = ('暂无收入' if row['wait']==float('inf') else '等 '+duration(row['wait'])) if waiting else ('现在熔炼' if row['key']=='melt' else '现在买')
        label(action,QRect(0,23,w-8,18),right,'#edc38c' if waiting else '#a7b8c6',panel.time_font)
        painter.setPen(Qt.NoPen)
        painter.setBrush(QColor('#28333e'))
        painter.drawRoundedRect(QRectF(8,30,width,4),2,2)
        painter.setBrush(QColor('#77dfc6' if first else '#7295a9'))
        painter.drawRoundedRect(QRectF(8,30,max(2,width*panel.ratios[i]),4),2,2)
        painter.restore()


class Panel(QWidget):
    def __init__(self):
        super().__init__(None,Qt.Window | Qt.WindowStaysOnTopHint | Qt.FramelessWindowHint)
        self.setWindowTitle('喝海助手')
        self.setAttribute(Qt.WA_ShowWithoutActivating)
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.js=QJSEngine(self)
        self.calculate=self.js.evaluate(Path(__file__).with_name('engine.js').read_text(encoding='utf8')+'\ncalculate')
        if not self.calculate.isCallable():
            raise RuntimeError(self.calculate.toString())
        self.state=None
        self.rows=[]
        self.detail=None
        self.samples=[]
        def font(size, weight, numeric=False):
            f=QFont()
            f.setFamilies(['Segoe UI Variable Text','Segoe UI','Noto Sans SC'] if numeric
                          else ['Noto Sans SC','Microsoft YaHei UI'])
            f.setPixelSize(size)
            f.setWeight(weight)
            if numeric and hasattr(f,'setFeature'):
                f.setFeature(QFont.Tag('tnum'),1)
            return f
        self.name_font=font(14,QFont.Medium)
        self.title_font=font(15,QFont.Bold)
        self.value_font=font(15,QFont.Medium,True)
        self.time_font=font(12,QFont.Normal,True)
        self.setFixedWidth(314)
        layout=QVBoxLayout(self)
        layout.setContentsMargins(10,9,10,10)
        layout.setSpacing(5)
        head=QHBoxLayout()
        head.setContentsMargins(0,0,0,0)
        head.setSpacing(3)
        layout.addLayout(head)
        self.idle=QCheckBox('挂机')
        self.idle.setChecked('--idle' in sys.argv)
        self.idle.toggled.connect(self.reset_view)
        head.addWidget(self.idle)
        head.addStretch()
        def control(text,name):
            button=QPushButton(text)
            button.setAccessibleName(name)
            button.setFixedSize(28,28)
            head.addWidget(button)
            return button
        self.fold=control('−','收起或展开')
        self.fold.setCheckable(True)
        self.fold.toggled.connect(self.collapse)
        close=control('×','关闭助手')
        close.setObjectName('close')
        close.clicked.connect(self.close)
        self.status=QLabel('正在连接游戏…')
        self.status.setWordWrap(True)
        layout.addWidget(self.status)
        self.items=QListWidget()
        self.items.setItemDelegate(Bars(self.items))
        self.items.setUniformItemSizes(True)
        self.items.setMouseTracking(True)
        self.items.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.items.setVerticalScrollMode(QListWidget.ScrollPerPixel)
        self.items.itemClicked.connect(self.toggle_detail)
        self.items.itemActivated.connect(self.activate_detail)
        self.items.currentRowChanged.connect(self.follow_selection)
        self.items.hide()
        layout.addWidget(self.items)
        self.reason=QLabel()
        self.reason.setWordWrap(True)
        self.reason.setObjectName('reason')
        self.reason.hide()
        layout.addWidget(self.reason)
        self.setStyleSheet("""
        QWidget {color:#e0edf6;font:13px 'Noto Sans SC','Microsoft YaHei UI'}
        QLabel {padding:8px;color:#bccfdf}
        #reason {border-top:1px solid #2b4052;padding:9px 7px 4px}
        QPushButton {border:0;border-radius:7px;color:#adc1d4;font:17px 'Segoe UI'}
        QCheckBox {spacing:7px;padding:4px 8px;color:#b9c9d6}
        QCheckBox:checked {color:#89ead4}
        QCheckBox::indicator {width:16px;height:16px}
        QCheckBox::indicator:unchecked {width:14px;height:14px;border:1px solid #98aabb;border-radius:3px}
        QCheckBox::indicator:unchecked:hover {border-color:#89ead4}
        QCheckBox::indicator:checked {image:url("CHECK_ICON")}
        QListWidget {background:transparent;border:0;outline:0}
        QScrollBar:vertical {background:transparent;width:4px}
        QScrollBar::handle:vertical {background:#597489;min-height:24px;border-radius:2px}
        QScrollBar::add-line:vertical,QScrollBar::sub-line:vertical {height:0}
        """.replace('CHECK_ICON',Path(__file__).with_name('checked.svg').resolve().as_posix()))
        screen=QApplication.primaryScreen().availableGeometry()
        self.adjustSize()
        self.move(screen.right()-self.width()-18,screen.y()+38)

    def paintEvent(self,event):
        p=QPainter(self)
        p.setRenderHint(QPainter.Antialiasing)
        p.setPen(QColor('#323e47'))
        p.setBrush(QColor(18,24,31,249))
        p.drawRoundedRect(QRectF(self.rect()).adjusted(.5,.5,-.5,-.5),12,12)

    def mousePressEvent(self,event):
        if event.button()==Qt.LeftButton and event.position().y()<42:
            self.windowHandle().startSystemMove()

    def reset_view(self):
        self.detail=None
        self.refresh()
        self.items.scrollToTop()
        self.items.setCurrentRow(0)

    def collapse(self,fold):
        self.fold.setText('+' if fold else '−')
        self.reset_view()

    def update_state(self,state):
        self.state=state
        if isinstance(state,dict) and not state['finished']:
            now=time.monotonic()
            earned=state['totalEarned']
            if self.samples and earned<self.samples[-1][1]:
                self.samples.clear()
            self.samples.append((now,earned))
            while len(self.samples)>2 and now-self.samples[0][0]>6:
                self.samples.pop(0)
        else:
            self.samples.clear()
        self.refresh()

    def real_income(self):
        if len(self.samples)<2:
            return None
        dt=self.samples[-1][0]-self.samples[0][0]
        if dt<0.4:
            return None
        return max(0.0,(self.samples[-1][1]-self.samples[0][1])/dt)

    def refresh(self):
        s=self.state
        if not isinstance(s,dict) or s['finished']:
            self.status.setText(str(s) if not isinstance(s,dict) else '本轮结束')
            self.status.show()
            self.detail=None
            self.rows=[]
            self.items.clear()
            self.items.hide()
            self.reason.hide()
            self.fit()
            return
        result=self.calculate.call([self.js.toScriptValue(dict(s,active=0 if self.idle.isChecked() else 100))])
        if result.isError():
            self.update_state(result.toString())
            return
        data=result.toVariant()
        self.rate=data['rate']
        self.income=data['income']
        self.rows=data['rows'][:1] if self.fold.isChecked() else data['rows']
        measured=self.real_income()
        if measured is not None:
            for row in self.rows:
                need=row['wait']*self.income if row['key']=='melt' else max(0.0,row['cost']-s['money'])
                row['wait']=0.0 if need<=0 else (need/measured if measured>0 else float('inf'))
        self.ratios=[r['score']/self.rows[0]['score'] for r in self.rows]
        self.status.setText('暂无收入，取消挂机可计算主动喝水收益' if not self.rate and self.idle.isChecked() else '暂无可用升级')
        self.status.setVisible(not self.rows)
        self.items.setVisible(bool(self.rows))
        self.items.blockSignals(True)
        names=[row['name'] for row in self.rows]
        for i,row in enumerate(self.rows):
            if i>=self.items.count():
                self.items.addItem('')
            self.items.item(i).setText(row['name']+'  '+metric(row)+'  '+('等待 '+duration(row['wait'])+'，' if row['wait'] else '')+'总计 '+duration(row['seconds']))
        while self.items.count()>len(self.rows):
            self.items.takeItem(self.items.count()-1)
        if self.detail not in names:
            self.detail=None
        if self.detail:
            self.items.setCurrentRow(names.index(self.detail))
        self.items.blockSignals(False)
        self.items.viewport().update()
        self.explain()

    def toggle_detail(self,item):
        name=self.rows[self.items.row(item)]['name']
        self.detail=None if self.detail==name else name
        self.explain()

    def activate_detail(self,item):
        self.detail=self.rows[self.items.row(item)]['name']
        self.explain()

    def follow_selection(self,i):
        if self.detail and 0<=i<len(self.rows) and not QApplication.mouseButtons():
            self.detail=self.rows[i]['name']
            self.explain()

    def explain(self):
        self.reason.setVisible(bool(self.detail))
        if self.detail:
            r=next(row for row in self.rows if row['name']==self.detail)
            if r['key']=='melt':
                timing=('等 '+duration(r['wait'])+'，' if r['wait'] else '')
                self.reason.setText(timing+'熔炼后重建约 '+duration(r['recovery']['time'])+
                    '，从现在到累计收入追平约 '+duration(r['seconds'])+'。\n'
                    '重置余额、帮手和升级。按手动起步、持续购买估算，对比本轮不再升级。')
                self.fit()
                return
            gap=r['cost']-self.state['money']
            price='总价 '+money(r['cost'])
            if gap>0:
                price+='，还差 '+money(gap)
            if r['key']=='discount':
                self.reason.setText(price+'\n'+r['why'])
                self.fit()
                return
            timing=('等 '+duration(r['wait'])+'，买后 '+duration(r['payback'])+' 回本\n') if gap>0 else ''
            change=money(self.income)+'/s → '+money(self.income+r['income'])+'/s'
            if self.income:
                change+='  (+'+number(100*r['income']/self.income)+'%)'
            if r.get('elapsed',0)>r['wait']:
                self.reason.setText(change+'   首笔 '+money(r['cost'])+'\n'+r['why']+
                    '\n整条路线 +'+money(r['planIncome'])+'/s，约 '+duration(r['seconds'])+' 回本')
            else:
                self.reason.setText(change+'\n'+price+'   共 '+duration(r['seconds'])+' 回本\n'+timing+r['why'])
        self.fit()

    def fit(self):
        area=self.screen().availableGeometry()
        space=area.height()-80
        if not self.reason.isHidden():
            self.reason.setFixedWidth(self.width()-20)
            rh=self.reason.heightForWidth(self.width()-20)
            self.reason.setFixedHeight(rh)
            space-=rh+6
        self.items.setFixedHeight(min(43*min(5,len(self.rows)),max(48,space)))
        self.layout().activate()
        self.adjustSize()
        if self.isVisible() and self.y()+self.height()>area.bottom():
            self.move(self.x(),max(area.top(),area.bottom()-self.height()))


if __name__=='__main__':
    app=QApplication(sys.argv)
    lock=QLockFile(QDir.tempPath()+'/DrinkOceanHelper.lock')
    if not lock.tryLock(0):
        sys.exit()
    panel=Panel()
    worker=Reader()
    worker.changed.connect(panel.update_state)
    panel.show()
    worker.start()
    app.exec()
    worker.requestInterruption()
    worker.wait()


