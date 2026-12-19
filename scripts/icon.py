# Draws the app icon (a crab) and writes build/icon.png, build/icon.ico and the tray icon.
# Run: python scripts/icon.py (needs Pillow). Sizes up to 32 px use a simpler drawing.
from PIL import Image, ImageDraw
import math
K=8
BG=(11,14,20,255);GOLD=(200,170,110,255);TEAL=(45,212,191,255);DARK=(15,118,110,255);CLEAR=(0,0,0,0)
def draw(small):
    im=Image.new('RGBA',(256*K,256*K),CLEAR);d=ImageDraw.Draw(im)
    e=lambda x,y,rx,ry,c:d.ellipse([(x-rx)*K,(y-ry)*K,(x+rx)*K,(y+ry)*K],fill=c)
    def line(ps,w,c):
        d.line([(x*K,y*K) for x,y in ps],fill=c,width=int(w*K),joint='curve')
        for x,y in ps:e(x,y,w/2,w/2,c)
    d.rounded_rectangle([0,0,256*K-1,256*K-1],52*K,fill=GOLD)
    b=10 if small else 12
    d.rounded_rectangle([b*K,b*K,(256-b)*K-1,(256-b)*K-1],(52-b)*K,fill=BG)
    w=17 if small else 12
    for s in(-1,1):
        X=lambda x:128+s*x
        legs=[[(60,158),(94,166),(98,196)],[(44,178),(70,194),(68,218)]] if small else [[(62,148),(98,150),(108,178)],[(58,164),(90,174),(94,202)],[(44,178),(70,194),(70,218)]]
        for l in legs:line([(X(x),y) for x,y in l],w,DARK if not small else TEAL)
        line([(X(58),138),(X(88),118),(X(84),86)],w+4,TEAL)
        cx,cy,r=X(80),66,33 if small else 31
        e(cx,cy,r,r,TEAL)
        ang=-90-s*18;h=24
        p=[(cx,cy+3)]+[(cx+r*1.5*math.cos(math.radians(ang+q)),cy+r*1.5*math.sin(math.radians(ang+q))) for q in(-h,h)]
        d.polygon([(x*K,y*K) for x,y in p],fill=BG)
        if not small:line([(X(22),122),(X(24),98)],9,TEAL)
    e(128,160,72,46,TEAL)
    if small:
        for s in(-1,1):e(128+s*25,150,12,14,BG)
    else:
        for s in(-1,1):
            e(128+s*24,94,17,17,(240,253,250,255));e(128+s*21,95,8,9,BG)
        d.arc([(128-24)*K,(150-14)*K,(128+24)*K,(150+26)*K],25,155,fill=BG,width=7*K)
        for x,y in((-46,150),(46,150),(-34,136),(34,136)):e(128+x,y,5,5,DARK)
    return im
big,sm=draw(False),draw(True)
def at(n):return (sm if n<=32 else big).resize((n,n),Image.LANCZOS)
if __name__ == '__main__':
    import base64, io, pathlib, re
    root = pathlib.Path(__file__).resolve().parent.parent
    at(256).save(root / 'build/icon.png')
    sizes = [256, 128, 64, 48, 32, 24, 16]
    ims = [at(n) for n in sizes]
    ims[0].save(root / 'build/icon.ico', sizes=[(n, n) for n in sizes], append_images=ims[1:])
    buf = io.BytesIO()
    at(32).save(buf, 'PNG', optimize=True)
    ts = root / 'src/main/trayIcon.ts'
    text = ts.read_text(encoding='utf8')
    text = re.sub(r"'[A-Za-z0-9+/=]{60,}'", "'" + base64.b64encode(buf.getvalue()).decode() + "'", text)
    ts.write_text(text, encoding='utf8', newline='\n')
