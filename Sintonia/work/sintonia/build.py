from pathlib import Path
from tempfile import TemporaryDirectory
import base64
import json
import re
import subprocess

root = Path(__file__).resolve().parent
scene = next((root.parent.parent / 'generated_images').glob('exec-*.png'))
css = (root / 'style.css').read_text()
hero = ''.join((root / 'hero.txt').read_text().split())
css = css.replace('__HERO__', hero)
for subset in ('arabic', 'latin'):
    data = base64.b64encode((root / 'fonts' / f'vazirmatn-{subset}.woff2').read_bytes()).decode()
    css = css.replace(f'__FONT_{subset.upper()}__', 'data:font/woff2;base64,' + data)
people = (root / 'people.js').read_text()
appearance = (root / 'appearance.js').read_text()
localization = '\n'.join((root / file).read_text() for file in ('translations.js', 'locale.js'))
app = (root / 'icons.js').read_text() + '\n' + (root / 'app.js').read_text().replace('// __WORKSPACE__', (root / 'workspace.js').read_text())
women = {'سارا','رها','شبنم','مریم','نرگس','نازنین','آیدا','ترانه','نیلوفر','ریحانه','هلیا','هستی','نگار','بهار','مینا','زهرا','الهام','ملیکا','نازلی','مهسا','آتنا','هانیه'}
names = re.findall(r"name:'([^']+)'", people)
names = [dict({4:'نیما کاشانی',8:'رها کاظمی',17:'مانی مهر',24:'شبنم شفیعی'}).get(i,name) for i,name in enumerate(names)]
with TemporaryDirectory(dir=root) as folder:
    folders = Path(folder)
    by_kind = {True: [], False: []}
    for i in range(25):
        row,col = divmod(i,5)
        width=1254
        step=width/5
        destination = folders / f'{i}.jpg'
        subprocess.run(['sips','-c','240','240','--cropOffset',str(round(row*step+5)),str(round(col*step+5)),
                        '-s','format','jpeg','-s','formatOptions','70',str(scene),'--out',str(destination)],
                       stdout=subprocess.DEVNULL,check=True)
        subprocess.run(['sips','-Z','100',str(destination)],stdout=subprocess.DEVNULL,check=True)
        by_kind[(row+col)%2==1].append('data:image/jpeg;base64,'+base64.b64encode(destination.read_bytes()).decode())
    offsets = {True:0,False:0}
    portraits = []
    for name in names:
        kind = name.split()[0] in women
        options = by_kind[kind]
        portraits.append(options[offsets[kind]%len(options)])
        offsets[kind]+=1
    app = app.replace('__PORTRAITS__',json.dumps(portraits))
html = (root / 'index.html').read_text().replace('__LOCALIZATION__',localization).replace('__APPEARANCE__',appearance).replace('__CSS__',css).replace('__PEOPLE__',people).replace('__APP__',app)
(root.parent.parent / 'outputs' / 'Sintonia.html').write_text(html)
(root / 'compiled.js').write_text(localization+'\n'+people+'\n'+app)
