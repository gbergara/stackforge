# Merge a translated batch (list T aligned to keys[start:]) into a locale file, checking placeholders match.
import json, re, sys, runpy
loc, batch, start = sys.argv[1], sys.argv[2], int(sys.argv[3])
keys = json.load(open('shots/es-keys.json'))
T = runpy.run_path(batch)['T']
d = json.load(open(loc)); bad = 0
for i, v in enumerate(T):
    k = keys[start + i]
    if sorted(re.findall(r'\{\{\w+\}\}', k)) != sorted(re.findall(r'\{\{\w+\}\}', v)): print('PLACEHOLDER', start + i, k, '→', v); bad += 1; continue
    d[k] = v
json.dump(d, open(loc, 'w'), ensure_ascii=False, indent=1); open(loc, 'a').write('\n')
print('merged', len(T) - bad, 'bad', bad, 'next', start + len(T))
