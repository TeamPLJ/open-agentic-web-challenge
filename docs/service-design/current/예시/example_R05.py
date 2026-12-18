"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if x.get('toolCode')=='MATCH' and 'candidateRef' in (x.get('modelAnswer') or {}):
        pick=x['modelAnswer']
        if set(pick)!={'candidateRef','delegate','clue'} or pick['clue']!='URL' or pick['delegate']!='Planner' or pick['candidateRef'] not in x.get('publicRefs',[]):return {'state':'INVALID'}
        x=dict(x,modelAnswer={k:pick[k] for k in ('clue','delegate')})
        verdict=solve(x)
        if verdict.get('delegate')=='Planner':verdict['candidateRef']=pick['candidateRef']
        return verdict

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
