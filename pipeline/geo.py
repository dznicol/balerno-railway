import math
Z=14;N=2**Z;X0,Y0=8038,5105
def px(lat,lon):
  x=(lon+180)/360*N; y=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*N
  return (x-X0)*256,(y-Y0)*256
def ll(x,y):
  x=x/256+X0;y=y/256+Y0
  lon=x/N*360-180; lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*y/N)))); return lat,lon
