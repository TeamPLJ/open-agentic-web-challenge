"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if x.get('module')!='FACE' or not x.get('ready') or not isinstance(x.get('modelVersion'),str) or not x['modelVersion'].strip() or x['modelVersion']!=x.get('installed'):return {'state':'HOLD'}
    if not x['ready'] or not x['verified'] or x['site']!=x['refSite'] or not x['items']:return {'state':'HOLD'}
    if not x.get('inTab') or x.get('expires_in',0)<=0 or x.get('version')!=x.get('observedVersion') or not x.get('observedVersion'):return {'state':'HOLD'}
    return dict(site=x['site'],job=x['job'],items=x['items'])
