"""Independent stationary-Schwarzschild fixture; run with Python/SciPy."""
import json
from math import sqrt, pi
from scipy.integrate import quad
from scipy.optimize import brentq

R = 45

def tangent(r):
    return r/sqrt(1-2/r)

def flight(rp, end, b, turning):
    # Substitute r = rp+s². Factor the radial cubic at an actual periapsis.
    def values(s, column):
        r = rp+s*s
        if turning:
            denom = 2*r**1.5/sqrt(r*r+rp*r+rp*rp-b*b)
        else:
            denom = 2*s/sqrt(1-b*b/r**2*(1-2/r))
        return denom*(b/r**2 if column == 0 else 1/(1-2/r))
    return [quad(values, 0, sqrt(end-rp), args=(j,), epsabs=3e-10,
                 epsrel=3e-10)[0] for j in (0, 1)]

def solve(emit, phi):
    bound = tangent(emit)
    threshold = flight(emit, R, bound, True)[0]
    if phi < threshold:
        b = brentq(lambda b: flight(emit, R, b, False)[0]-phi, 0, bound*(1-1e-13))
        return b,flight(emit,R,b,False)[1]
    def turn(r):
        b = tangent(r)
        return [a+c for a,c in zip(flight(r,R,b,True),flight(r,emit,b,True))]
    r = brentq(lambda r: turn(r)[0]-phi, 3.00001, emit)
    return tangent(r),turn(r)[1]

out = []
for radius in [6.8, 8.6, 10.1]:
    for phi in [.03,.28,.91,1.57,2.2,2.74,pi,3.87,4.77,5.31,6.22]:
        b,delay=solve(radius,phi)
        out.append(dict(radius=radius,phi=phi,b=b,delay=delay))
print(json.dumps(out, indent=2))
