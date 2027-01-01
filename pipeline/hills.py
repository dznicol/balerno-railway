"""The Pentlands and the country beyond the modelled ground, from coarser AWS terrain tiles (zoom 11). Writes data/hills.bin."""
import numpy as np, math, os, json, urllib.request, io; from PIL import Image; from scipy import ndimage as nd
X0,X1,Y0,Y1=1003,1007,637,641; os.makedirs('tiles11',exist_ok=True); A=np.zeros(((Y1-Y0+1)*256,(X1-X0+1)*256),np.float32)
for x in range(X0,X1+1):
    for y in range(Y0,Y1+1):
        f=f'tiles11/{x}_{y}.png'
        if not os.path.exists(f): open(f,'wb').write(urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/{x}/{y}.png',timeout=30).read())
        im=np.asarray(Image.open(f).convert('RGB')).astype(np.float32); A[(y-Y0)*256:(y-Y0+1)*256,(x-X0)*256:(x-X0+1)*256]=im[...,0]*256+im[...,1]+im[...,2]/256-32768
J=json.load(open('stage2.json')); MPP,W,H=J['MPP'],J['W'],J['H']; st=70.0; xs=np.arange(-16000,16001,st); zs=np.arange(-9000,15001,st); gx,gz=np.meshgrid(xs,zs)
lx=(gx/MPP+W/2+8038*256)/8-X0*256; lz=(gz/MPP+H/2+5105*256)/8-Y0*256; h=np.clip(nd.map_coordinates(A,[lz-.5,lx-.5],order=3,mode='nearest'),0,900); print('hills',h.shape,round(float(h.max())),'m')
hd=np.array([len(xs),len(zs),xs[0],zs[0],st],np.float32); open('../data/hills.bin','wb').write(hd.tobytes()+np.round(h*50).astype('<u2').tobytes())
