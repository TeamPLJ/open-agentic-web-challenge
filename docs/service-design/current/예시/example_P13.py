"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x.get('purpose')!='NOTICE' or not x['enabled'] or not x['consented'] or x['cancelling'] or x['registration']!=x['noticeFor']:return {'state':'STOP'}
    notice=x.get('notice',{})
    if notice.get('site')!=x.get('site') or notice.get('service') not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(x.get('site'),[]) or not notice.get('postId'):return {'state':'STOP'}
    return dict(state='CANDIDATE',write=False,clue='URL',site=x['site'],service=notice['service'],postId=notice['postId'])
