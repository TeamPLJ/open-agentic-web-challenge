"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('settingsChanged'):return dict(state='RESET',active=False,cleared=['session','grant','approval','key'],calls=0)
    if x['peerChange'] or not x['direct']:return {'state':'STOP','calls':0}
    if x['mode']=='DEFAULT':return {'route':'DEFAULT','ready':True} if x.get('defaultAvailable') else {'state':'SETUP','calls':0}
    if x['mode']!='BYOK' or x.get('keyReady') is not True or not all(isinstance(x.get(k),str) and x[k].strip() for k in ('provider','model')):return {'state':'SETUP','calls':0}
    return dict(route=x['mode'],provider=x['provider'],model=x['model'],ready=True)
