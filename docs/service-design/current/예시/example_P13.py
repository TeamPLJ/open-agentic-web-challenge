"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if x.get('purpose')!='NOTICE' or not x['enabled'] or not x['consented'] or x['cancelling'] or x['registration']!=x['noticeFor']:return {'state':'STOP'}
    notice=x.get('notice',{})
    if notice.get('site')!=x.get('site') or notice.get('service') not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(x.get('site'),[]) or not notice.get('postId'):return {'state':'STOP'}
    return dict(state='CANDIDATE',write=False,clue='URL',site=x['site'],service=notice['service'],postId=notice['postId'])
