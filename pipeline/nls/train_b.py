"""Train the building / not-building classifier on hand-labelled candidates (numbers from label.py)."""
import numpy as np, pickle; from label import R,cand; from hatch import detect; from sklearn.ensemble import RandomForestClassifier
POS={0:[1,2,4,9,10,13,14,15,16,17,18,20,21,25,27,28,33,38,40,41,44,45,49,50,52,53,59,61,63,65,69,72,73,77,84,88,91,93,94,97,116,118,122,134,137,142,148,151,159,173,200],
 1:[1,18,26,37,51,52,69,71,72,78,89,113,126,128,133,139],2:[1,3,7,8,17,20,21,24,26,28,31,34,35,40,42,45,47,48,51,52,57,62,63,64,65,72,75,76,81,86,94,98,101,105,111,114],4:[47,52,53,54,67,77,79,90,91,95,100]}
AMB={0:[8,23,46,144,30],1:[79,124,125,41,101,8,24,91,98,88,119,130],2:[4,5,12,22,38,58,60,67,70,41,61,71,43,44,37,36,32,50,55,23],4:[58,86,65]}
XS=[];Y=[]
for q in POS:
    im,r=cand(*R[q]); m0,l0,X0_,_=detect(im,r,False); y0=np.zeros(len(X0_)); y0[POS[q]]=1; y0[AMB[q]]=np.nan; y0[0]=0
    m,lab,X,cen=detect(im,r); n=len(X); pm=y0[l0]; A=np.maximum(np.bincount(lab.ravel(),minlength=n),1)
    fp=np.bincount(lab.ravel(),weights=(pm==1).ravel().astype(float),minlength=n)/A; fa=np.bincount(lab.ravel(),weights=np.isnan(pm).ravel().astype(float),minlength=n)/A
    k=np.where((fa<0.3)&((fp>0.6)|(fp<0.2)))[0]; k=k[k>0]; XS.append(X[k]); Y.append((fp[k]>0.6).astype(int))
for c_ in [(7230,560,300),(7150,420,260),(6640,1330,200),(6920,1420,260),(7560,700,260),(7050,700,200)]:          # streets of solid tenements: big hatched shapes are buildings
    m,lab,X,cen=detect(*cand(*c_)); k=np.where((X[:,0]>np.log(5000))&(X[:,6]>0.75))[0]; k=k[k>0]; XS.append(X[k]); Y.append(np.ones(len(k),int)); print(c_,len(k))
X=np.concatenate(XS);y=np.concatenate(Y); c=RandomForestClassifier(500,class_weight='balanced',min_samples_leaf=2,oob_score=True,random_state=1).fit(X,y)
p=c.oob_decision_function_[:,1]>.5; print('n',len(y),'pos',y.sum(),'missed',(y==1)[~p].sum(),'false',(y==0)[p].sum()); print(np.round(c.feature_importances_,2)); pickle.dump(c,open('bclf.pkl','wb'))
