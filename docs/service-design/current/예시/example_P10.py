"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if not x['available']:return {'code':'LOOKUP_FAILED'}
    if not x['record'] or not x.get('account') or x.get('site')!=x['record'].get('site') or x['account']!=x['owner'] or x['requestId']!=x['record']['requestId']:return {'code':'NOT_FOUND'}
    row=x['record']
    if 'currentRegistration' in x:
        live=x['currentRegistration']
        if not row.get('registration') or live.get('registration')!=row['registration'] or live.get('site')!=x['site'] or live.get('owner')!=x['account'] or type(live.get('enabled')) is not bool:return {'code':'NOT_FOUND'}
        row=dict(row,enabled=live['enabled'])
    return {k:row[k] for k in ('site','requestId','receiptId','code','revision','registration','enabled','service','postId','missing') if k in row}
