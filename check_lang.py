# Проверка переводов: все ключи на месте, плейсхолдеры {x} совпадают с русским
import json, re, sys, pathlib
ru = json.loads(pathlib.Path('src/ru.json').read_text(encoding='utf-8'))
ph = lambda s: sorted(re.findall(r'\{\w+\}', s))
bad = 0
for f in sorted(pathlib.Path('lang').glob('*.json')):
    d = json.loads(f.read_text(encoding='utf-8'))
    miss = [k for k in ru if k not in d]; extra = [k for k in d if k not in ru]
    wrong = [k for k in ru if k in d and ph(ru[k]) != ph(d[k])]
    empty = [k for k in d if not str(d[k]).strip()]
    if miss or extra or wrong or empty:
        bad += 1; print(f.name, 'missing', miss[:8], 'extra', extra[:8], 'placeholders', wrong[:8], 'empty', empty[:5])
    else: print(f.name, 'ok', len(d))
sys.exit(1 if bad else 0)
