import json,urllib.request,time
M="https://testnet.mirrornode.hedera.com"
u=M+"/api/v1/contracts/0.0.11380194/results/logs?limit=100&order=asc"
logs=[]
while u:
    d=json.load(urllib.request.urlopen(u)); logs+=d['logs']
    nx=d['links'].get('next'); u=(M+nx) if nx else None
from collections import Counter
print(len(logs), Counter(l['topics'][0][:10] for l in logs))
users=set()
for l in logs:
    if len(l['topics'])>1: users.add('0x'+l['topics'][1][-40:])
json.dump({'logs':len(logs),'users':sorted(users)},open('users.json','w'))
print('users',len(users))
