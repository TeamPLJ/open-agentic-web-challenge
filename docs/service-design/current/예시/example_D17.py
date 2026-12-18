"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if 'settings' in x:
        if not x.get('public') or set(x['settings'])-{'mode','provider','model'}:return {'state':'STOP','calls':0}
        return dict(settings=x['settings'])
    if x.get('public') and x.get('state') in ('REJECTED','VERIFY_ACCOUNT','RETRY_CHECK'):
        return dict(display=x['state'],code=x['code'])
    if x.get('public') and x.get('state') in ['STOP','INVALID','SETUP','RESET','CYCLE','OVER_BUDGET']:return dict(display=x['state'])
    if 'reply' in x and x.get('public'):return dict(display=x['reply'])
    if not x['public'] or not x['start'] or not x['message'].strip():return {'state':'STOP','calls':0}
    return dict(agent='Intake',message=x['message'].strip())
