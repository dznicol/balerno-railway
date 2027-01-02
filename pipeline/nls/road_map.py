"""Village roads read by eye off the zoom-18 map (z16 px; the printed spot-height crosses sit on the crown of the road), then
each point slid across the road, by at most 3 m, to the middle of the two printed edges. Writes roads.json: centre line, width."""
import numpy as np, json, os; from scipy import ndimage as nd; from z18 import *
ROADS=dict(
 lanark=[(940,5632),(974.5,5617),(1037.6,5582.5),(1085,5573),(1140,5560),(1195,5549),(1240,5539),(1286,5530.4),(1310,5533),(1332,5542),(1357,5550),(1378.5,5549),(1422.4,5528.7),(1462,5508),(1475,5504.6),(1496,5507.6),(1531,5517),(1554,5515.5),(1592,5503),(1635,5482),(1679,5461.6),(1765,5420),(1820,5390),(1902,5346),(1984.7,5310.8),(2061,5277.5),(2139,5231),(2170,5205),(2200,5183),(2250,5163),(2299,5150.6),(2345,5130),(2378,5109),(2455,5061.6),(2529,5011.8),(2595,4967.8),(2630,4942),(2658.5,4924.4),(2695,4911),(2735.3,4897.4),(2770,4893),(2806,4887),(2850,4873.5),(2886,4856),(2954,4827),(2970.6,4821),(3015,4794.7),(3041.6,4771.8),(3109.6,4717.8),(3150,4696),(3190,4679),(3269,4638),(3349,4596),(3426.7,4554.7),(3494,4522),(3573,4486),(3615,4463),(3656,4439),(3715,4406.6),(3740.6,4387),(3790,4349),(3838.6,4313.6),(3872.6,4288),(3940.6,4238.9),(4018.9,4184.7),(4070,4160),(4101,4141.6),(4133.9,4115.8),(4203.7,4062),(4282.8,4006),(4330,3985),(4375,3966),(4443,3935),(4495.7,3903.5),(4528,3880),(4560,3845),(4585.5,3807.5),(4605.7,3762),(4622,3724),(4659,3692),(4733,3628),(4779,3588),(4850,3526),(4885,3487),(4908,3444),(4922,3408),(4935,3375),(4954,3331),(4979,3289),(4998,3240),(5008,3197),(5018,3150),(5032,3105),(5053,3061),(5086.8,3026),(5147,2963),(5180,2935),(5215,2907.7),(5250,2881),(5286,2858),(5345,2810),(5395,2772),(5436,2750),(5478,2731),(5512,2706),(5548,2681),(5590,2658)],
 kirkgate=[(2747,4899),(2738.5,4913.7),(2736,4924.5),(2736.6,4940),(2738.8,4955.6),(2741,4969.6),(2742.5,4983.5),(2728.5,4996),(2720.8,5013),(2720.8,5027),(2727,5042.5),(2736,5058),(2741.6,5062.7),(2750,5075),(2767.7,5093),(2796,5124),(2818,5159.8),(2836,5179),(2850,5205),(2865,5237),(2893,5300),(2920,5360)],
 lymphoy=[(2739,5062),(2727,5085),(2700,5115),(2650,5160),(2595,5207),(2550,5245)],
 curriehill=[(2736,4896),(2739,4884),(2741.4,4850),(2737,4815),(2731,4785)],
 baberton=[(3838.8,4312),(3821.6,4279),(3795,4237),(3773,4203),(3746.5,4155),(3745,4125),(3754,4100)],
 belmont=[(3773,4203),(3732,4224),(3670,4258)],
 stationbrae=[(3852.6,4306),(3858.8,4325.6),(3849,4341),(3830,4360),(3832,4368.7),(3846,4373)],
 villas=[(4131.6,4112),(4124,4098),(4114,4088),(4095,4085.5),(4054,4085.6)],
 woodhallterrace=[(3772,4204),(3782,4197),(3796,4182),(3812,4160),(3830,4146),(3862,4128),(3888,4112),(3912,4100)],
 bavelaw=[(1357,5552),(1342,5594),(1326.5,5625),(1313,5659),(1302,5690)],
 gillespie=[(4443,3936),(4455,3957),(4472,3974.7),(4504,3988),(4537.7,3998),(4611,4011),(4671,4015),(4709,4018),(4747.5,4025.5),(4785.8,4037),(4822,4047),(4845,4055),(4876,4049.6),(4899,4034),(4922,4007.5),(4937,3984.5),(4954,3969),(4969.6,3973),(4990.6,3984.5),(5013.6,3994),(5033,4001.7),(5071,4003.6),(5110,4005.5),(5150,4005),(5183.7,4001),(5199,3993.6),(5237,3965)])
SNAP={'lanark':1,'gillespie':1,'curriehill':1,'baberton':1}
# read again beside the houses, where the snapping above settled on a garden wall or a house front: the road runs through these points
HAND=dict(lanark=[(2735.3,4898.5),(2749,4900),(2766,4899.2),(2787.5,4894.8),(2806,4888)],belmont=[(3769.3,4209.4),(3736.2,4227.5),(3680,4260),(3668,4267)])
def by_hand(out):
    for n,h in HAND.items():
        h=np.array(h); p=np.array(out[n]['p']); o=np.argsort(h[:,0]); x=p[:,0]; lo,hi=h[:,0].min(),h[:,0].max(); y=np.interp(x,h[o,0],h[o,1]); k=np.clip(np.minimum(x-lo+14,hi+14-x)/14,0,1) if n=='lanark' else 1
        p[:,1]+=(y-p[:,1])*k; p=nd.gaussian_filter1d(p,1.5,axis=0,mode='nearest') if n!='lanark' else p; out[n]['p']=[[round(float(v),2) for v in q] for q in p]
    return out
def dense(P,st=3.0):
    P=np.array(P,float); d=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))]; s=np.arange(0,d[-1],st); return np.stack([np.interp(s,d,P[:,k]) for k in (0,1)],1)
if __name__=='__main__':
    out={}
    for n,P in ROADS.items():
        p=dense(P); s=nd.gaussian_filter1d(p,2.0,axis=0,mode='nearest'); wid=9.0
        if n in SNAP:
            lo=np.floor(s.min(0)-20); hi=np.ceil(s.max(0)+20); g=np.asarray(region(*lo,*hi)).astype(np.float32).min(-1)
            t=np.gradient(s,axis=0); t/=np.hypot(*t.T)[:,None]; nrm=np.stack([-t[:,1],t[:,0]],1); off=np.arange(-9,9.01,0.25)
            prof=np.zeros((len(s),len(off)),np.float32)
            for a in np.arange(-3,3.1,0.5):                                                                # dark along the road = a printed edge
                q=(s[:,None]+nrm[:,None]*off[None,:,None]+t[:,None]*a-lo)*4; prof+=np.clip((190-nd.map_coordinates(g,[q[...,1],q[...,0]],order=1,mode='nearest'))/120,0,1)/13
            best=np.full((len(s),25),-9.); bw=np.zeros((len(s),25)); cs=np.arange(-3,3.01,0.25)            # centre offset x half width
            for i,c in enumerate(cs):
                for h in np.arange(2.6,5.3,0.25):
                    a=prof[:,int(round((c-h+9)*4))]+prof[:,int(round((c+h+9)*4))]; m=a-abs(c)*.02>best[:,i]; best[m,i]=(a-abs(c)*.02)[m]; bw[m,i]=h*2
            D=np.zeros_like(best); B=np.zeros(best.shape,int); D[0]=best[0]                                  # smoothest consistent choice along the road
            for k in range(1,len(s)):
                C=D[k-1][None]-np.abs(cs[:,None]-cs[None])*.9; B[k]=C.argmax(1); D[k]=best[k]+C.max(1)
            j=[int(D[-1].argmax())]
            for k in range(len(s)-1,0,-1): j.append(B[k][j[-1]])
            j=np.array(j[::-1]); s=s+nrm*cs[j][:,None]; wid=float(np.median(bw[np.arange(len(s)),j]))*1.343; s=nd.gaussian_filter1d(s,2.5,axis=0,mode='nearest')
        out[n]=dict(p=[[round(float(v),2) for v in q] for q in s],w=round(wid,1)); print(n,len(s),out[n]['w'])
    json.dump(by_hand(out),open(os.path.join(HERE,'roads.json'),'w'))
