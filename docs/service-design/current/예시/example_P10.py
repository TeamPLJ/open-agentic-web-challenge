"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if not x['available']:return {'code':'LOOKUP_FAILED'}
    if not x['record'] or not x.get('account') or x.get('site')!=x['record'].get('site') or x['account']!=x['owner'] or x['requestId']!=x['record']['requestId']:return {'code':'NOT_FOUND'}
    row=x['record']
    return {k:row[k] for k in ('site','requestId','receiptId','code','revision','registration','enabled','service','postId','missing') if k in row}
