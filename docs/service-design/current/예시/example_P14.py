"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('purpose')!='CANCEL':return {'state':'STOP'}
    if 'confirmation' in x:
        r=x['confirmation']
        return {'state':'CLOSED'} if x['owner']==x['account'] and r.get('site')==x['site'] and r.get('requestId')==x['issued'] and r.get('registration')==x['registration'] and r.get('code')=='RESOLVED' and r.get('enabled') is False else {'state':'STOP'}
    if not x['enabled'] or not x['consented'] or x['owner']!=x['account'] or x['pending']:return {'state':'STOP'}
    return dict(kind='CANCEL',ref=x['registration'],requestId=x['issued'])
