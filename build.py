# Сборка index.html из src/: шаблон + русские тексты + крот + генератор фона.
#   python3 build.py        — index.html для превью (без сервера: демо-друзья, демо-покупки)
#   python3 build.py --tg   — ещё и bot/public/: игра для Telegram (SDK Telegram, адрес сервера и имя бота из TG ниже)
import json, pathlib, shutil, sys
# ADS — блок AdsGram за награду, INT — межэкранный блок (выключен: пусто; его номер int-65339), APP — короткое имя Mini App (t.me/krotcoinbot/play)
TG = {'API': 'https://krotcoin.kacethik.workers.dev', 'BOT': 'krotcoinbot', 'ADS': '65338', 'INT': '', 'APP': 'play'}
root = pathlib.Path(__file__).parent
src = root / 'src'
tpl = (src / 'template.html').read_text(encoding='utf-8')
ru = json.loads((src / 'ru.json').read_text(encoding='utf-8'))
out = (tpl.replace('/*RU*/', json.dumps(ru, ensure_ascii=False, separators=(',', ':')))
          .replace('<!--MOLE-->', (src / 'mole.svg').read_text(encoding='utf-8'))
          .replace('//SCENE', (src / 'scene.js').read_text(encoding='utf-8')))
assert '/*RU*/' not in out and '<!--MOLE-->' not in out and '//SCENE' not in out
(root / 'index.html').write_text(out, encoding='utf-8')
print('index.html', len(out), 'bytes,', len(ru), 'strings')

if '--tg' in sys.argv:
    cfg = "const CFG={API:'',BOT:'your_game_bot',ADS:'',INT:'',APP:''};"
    sdk = '<!-- В Telegram добавить: <script src="https://telegram.org/js/telegram-web-app.js"></script> -->'
    assert cfg in out and sdk in out
    tg = (out.replace(cfg, 'const CFG=' + json.dumps(TG, separators=(',', ':')) + ';')
             .replace(sdk, '<script src="https://telegram.org/js/telegram-web-app.js"></script>'))
    pub = root / 'bot' / 'public'
    shutil.rmtree(pub, ignore_errors=True)
    shutil.copytree(root / 'img', pub / 'img')
    shutil.copytree(root / 'lang', pub / 'lang')
    (pub / 'index.html').write_text(tg, encoding='utf-8')
    # TON Connect: скрипт (Apache-2.0) и манифест — кошельки читают его по полному адресу
    shutil.copy(root / 'vendor' / 'tonconnect-ui.min.js', pub / 'tonconnect-ui.min.js')
    shutil.copy(root / 'vendor' / 'LICENSE-tonconnect-ui.txt', pub / 'LICENSE-tonconnect-ui.txt')
    manifest = {'url': TG['API'], 'name': 'Crypto Mole', 'iconUrl': TG['API'] + '/img/icon-180.png'}
    (pub / 'tonconnect-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
    print('bot/public/index.html для Telegram:', TG['API'], '@' + TG['BOT'])
