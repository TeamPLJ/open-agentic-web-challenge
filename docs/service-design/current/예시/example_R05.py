"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('checkBudget'):
        return dict(chain=x['chain'],projected=x['projected'],remoteStep=x.get('remoteStep') is True)
    if x.get('budgetState') in ('CYCLE','OVER_BUDGET'):return dict(state=x['budgetState'],calls=0)
    if not x.get('budgetAllowed'):return {'state':'STOP','calls':0}
    if not x['ready'] or not x['instructions'] or not x['message'] or x['agent']!=x.get('authorizedAgent',x['start']) or not x['browser']:return {'state':'STOP','calls':0}
    answer=x.get('modelAnswer') or {}
    if x.get('toolCode')=='EMPTY':return dict(code='EMPTY',state='REPLAN')
    if x.get('toolCode') and not answer.get('delegate'):
        if x['toolCode']!='MATCH' or not isinstance(answer.get('reply'),str) or not answer['reply'].strip() or set(answer)!={'reply'}:return {'state':'INVALID'}
        return dict(reply=answer['reply'])
    if x.get('toolCode') not in (None,'MATCH') or answer.get('clue') not in ('URL','ACCOUNT','PAST','COPY'):return {'state':'INVALID'}
    if set(answer)!={'delegate','clue'} or answer['delegate'] not in x['allowed']:return {'state':'INVALID'}
    return dict(delegate=x['modelAnswer']['delegate'],clue=x['modelAnswer']['clue'])
