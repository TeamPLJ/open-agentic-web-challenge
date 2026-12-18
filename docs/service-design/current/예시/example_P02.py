"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['action']=='get_post_public' and (not isinstance(x.get('postId'),str) or not x['postId'].isascii() or not x['postId'].isdigit()):return {'code':'UNSUPPORTED'}
    if x['site']=='SOCIAL' and x['action']=='lookup_profile' and x['alias']:return dict(action=x['action'],args={'alias':x['alias']})
    if x['site']=='SOCIAL' and x['action']=='get_post_public' and x['service'] in ['PROFILE','PHOTO']:return dict(action=x['action'],args=dict(service=x['service'],postId=x['postId']))
    return {'code':'UNSUPPORTED'}
