import numpy as np, math, json, sys
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
X0,Y0,NX,NY=32155,20422,32,26
M=Image.new('RGB',(NX*256,NY*256),(255,255,255))
import os
for x in range(NX):
  for y in range(NY):
    f=f'z16/{X0+x}_{Y0+y}.png'
    if os.path.exists(f): M.paste(Image.open(f).convert('RGB'),(x*256,y*256))
M.save('mosaic.png')
M.resize((NX*256//8,NY*256//8)).save('mos_small.png')
