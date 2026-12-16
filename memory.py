import ctypes as c
import struct
import re
import psutil

kernel = c.WinDLL("kernel32", use_last_error=True)
ptr = c.c_void_p
size = c.c_size_t
kernel.OpenProcess.restype = ptr
kernel.ReadProcessMemory.argtypes = [ptr, ptr, ptr, size, c.POINTER(size)]
kernel.VirtualQueryEx.argtypes = [ptr, ptr, ptr, size]
kernel.CloseHandle.argtypes = [ptr]


class Game:
    def __init__(self):
        self.pid = next((p.pid for p in psutil.process_iter(['name'])
                         if (p.info['name'] or '').lower() == 'drinktheocean.exe'), None)
        if not self.pid:
            raise RuntimeError('等待启动 Drink the Ocean')
        self.handle = kernel.OpenProcess(0x410, False, self.pid)
        if not self.handle:
            raise RuntimeError('无法读取游戏，请检查两个程序的运行权限')

    def close(self):
        if self.handle:
            kernel.CloseHandle(self.handle)
            self.handle = None

    def read(self, address, length):
        data = c.create_string_buffer(length)
        if not kernel.ReadProcessMemory(self.handle, address, data, length, None):
            raise ValueError('游戏状态暂不可读')
        return data.raw

    def find(self):
        # Godot 的脚本成员按声明顺序保存在连续的 Variant 中。
        types = [3]*6+[27,2,2,28,3,3,2,28,1,9,3,3,2,1,27]
        pattern = re.compile(b'.{20}'.join(re.escape(struct.pack('<I',t)) for t in types),re.S)
        info = c.create_string_buffer(48)
        pos = 0
        while kernel.VirtualQueryEx(self.handle,pos,info,48):
            start,_,_,length,state,prot,kind = struct.unpack_from('<QQI4xQIII',info)
            pos = start+length
            if state!=0x1000 or prot!=4 or kind!=0x20000:
                continue
            for offset in range(0,length,4194304):
                try:
                    block=self.read(start+offset,min(length-offset,4194304+512))
                except ValueError:
                    continue
                for match in pattern.finditer(block):
                    yield start+offset+match.start()

    def array(self, obj, expected, maximum):
        data = struct.unpack('<Q', self.read(obj+16,8))[0]
        if not data:
            return []
        length = struct.unpack('<Q',self.read(data-16,8))[0]
        if length > maximum:
            raise ValueError('数组长度异常')
        values = []
        for t, value in struct.iter_unpack('<I4x'+('d' if expected==3 else 'q')+'8x',
                                           self.read(data,24*length)):
            if t != expected:
                raise ValueError('数组类型异常')
            values.append(value)
        return values

    def fields(self, obj, keys):
        node = struct.unpack('<Q',self.read(obj+32,8))[0]
        values = {}
        for _ in range(512):
            if not node or len(values)==len(keys):
                return values
            node,kind,key,t,value = struct.unpack('<Q8xI4xQ8xI4x8s',self.read(node,56))
            if kind!=4 or t not in (1,2,3):
                continue
            name = self.read(key,64).decode('utf-32le','ignore').split(chr(0))[0]
            if name in keys:
                values[name] = struct.unpack({1:'<?7x',2:'<q',3:'<d'}[t],value)[0]
        raise ValueError('字典异常')

    def snapshot(self, addr):
        block = self.read(addr,98*24)

        def get(i,kind):
            t,value = struct.unpack_from('<I4x'+('d' if kind==3 else 'q'),block,24*i)
            if t!=kind:
                raise ValueError('游戏版本或状态变化')
            return value

        keys = 'belly speed flush reach hold crit cheeks power training discount'.split()
        s = self.fields(get(6,27),keys)
        counts = self.array(get(9,28),2,13)
        work = self.array(get(32,28),3,13)
        toilets = self.array(get(94,28),2,8)
        hints = self.fields(get(20,27),{'tab_straw','tab_helpers','tab_gold'})
        ducks = self.fields(get(78,27),{'ducks'}).get('ducks',0)
        sale = self.fields(get(79,27),{'sale'}).get('sale',0)
        money, tool, bars, arch = get(0,3),get(7,2),get(21,2),get(71,3)
        earned,past,offset = get(29,3),get(30,3),get(31,2)
        if not (0<=earned<=1e300 and 0<=past<=1e300 and abs(offset)<=1500
                and len(counts)==len(work)==13 and len(s)==len(keys)
                and all(0<=v<=40 for v in s.values())
                and all(0<=v<=10000 for v in counts)
                and all(0<=v<=1 for v in work)
                and 0<=money<=1e300 and 0<=tool<=16 and 0<=bars<=1500
                and 1<=arch<=100 and 0<=ducks<=10
                and len(set(toilets))==len(toilets) and all(1<=x<=8 for x in toilets)):
            raise ValueError('游戏数据尚未就绪')
        s.update({f'n{i}':v for i,v in enumerate(counts)})
        s.update(money=money,tool=tool,wc=len(toilets),sale=sale>0,
                 toolOpen='tab_straw' in hints,crewOpen='tab_helpers' in hints,
                 mult=1.1**bars*(1+.01*ducks)*arch,uptime=work,work=100,
                 active=100,walk=4.5,finished=bool(get(14,1)),bars=bars,
                 goldOpen='tab_gold' in hints,totalEarned=min(1e300,earned+past),
                 ingotOffset=offset)
        return s

    def locate(self):
        for addr in self.find():
            try:
                self.snapshot(addr)
                return addr
            except ValueError:
                continue
        raise RuntimeError('等待存档载入或兼容的游戏版本')

