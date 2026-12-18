"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if x.get('settingsChanged'):return dict(state='RESET',active=False,cleared=['session','grant','approval','key'],calls=0)
    if x['peerChange'] or not x['direct']:return {'state':'STOP','calls':0}
    if x['mode']=='DEFAULT':return {'route':'DEFAULT','ready':True} if x.get('defaultAvailable') else {'state':'SETUP','calls':0}
    if x['mode']!='BYOK' or x.get('keyReady') is not True or not all(isinstance(x.get(k),str) and x[k].strip() for k in ('provider','model')):return {'state':'SETUP','calls':0}
    return dict(route=x['mode'],provider=x['provider'],model=x['model'],ready=True)
