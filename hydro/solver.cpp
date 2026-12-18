// Low-resolution, 3-D Newtonian equal-mass SPH; no collision/merge trigger.
// Usage: solver OUTPUT_DIR [particles_per_star=256] [dt=0.008]; directory must exist.
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <vector>
using std::vector; using std::sqrt;
constexpr double pi=3.14159265358979323846,gm=2./3.,K=.42422;
struct V {double x=0,y=0,z=0; V operator+(V a)const{return{x+a.x,y+a.y,z+a.z};}V operator-(V a)const{return{x-a.x,y-a.y,z-a.z};}V operator*(double a)const{return{x*a,y*a,z*a};}V&operator+=(V a){x+=a.x;y+=a.y;z+=a.z;return *this;}V&operator-=(V a){x-=a.x;y-=a.y;z-=a.z;return *this;}double dot(V a)const{return x*a.x+y*a.y+z*a.z;}double len()const{return sqrt(dot(*this));}V cross(V a)const{return{y*a.z-z*a.y,z*a.x-x*a.z,x*a.y-y*a.x};}};
struct P {V x,v,a;double u=0,rho=0,du=0,heat=0,dheat=0,phi=0;};
using State=vector<P>;
struct Sim {
 double m,h,eps,C;
 Sim(int n):m(1./n),h(.195*std::cbrt(256./n)),eps(.48*h),C(21./(16*pi*h*h*h)){}
 void eval(State&s,bool relax=false) const {
  int n=s.size(); for(auto&p:s){p.rho=m*C;p.a={};p.du=p.dheat=p.phi=0;}
  for(int i=0;i<n;i++)for(int j=i+1;j<n;j++){
   V r=s[i].x-s[j].x;double r2=r.dot(r);if(r2>=4*h*h)continue;
   double q=sqrt(r2)/h,z=1-.5*q,z2=z*z,w=m*C*z2*z2*(2*q+1);
   s[i].rho+=w;s[j].rho+=w;
  }
  vector<double> A(n),cs(n);
  for(int i=0;i<n;i++){auto&p=s[i]; if(relax)p.u=K*std::pow(p.rho,gm)/gm;
   if(!(p.u>0)||!std::isfinite(p.u))throw std::runtime_error("invalid thermal energy");
   A[i]=gm*p.u/p.rho;cs[i]=sqrt((1+gm)*gm*p.u);
  }
  for(int i=0;i<n;i++)for(int j=i+1;j<n;j++){
   auto&a=s[i];auto&b=s[j];V r=a.x-b.x;double r2=r.dot(r),g=1./sqrt(r2+eps*eps);
   a.phi-=m*g;b.phi-=m*g;double f=-m*g*g*g;
   if(r2<4*h*h){
    double q=sqrt(r2)/h,z=1-.5*q,d=-5*C*z*z*z/(h*h);
    double vr=(a.v-b.v).dot(r),mu=h*std::min(0.,vr)/(r2+.01*h*h);
    double visc=(-.5*(cs[i]+cs[j])*mu+2*mu*mu)/(.5*(a.rho+b.rho));
    f-=m*(A[i]+A[j]+visc)*d;
    double work=m*vr*d, heat=.5*visc*work;
    a.du+=A[i]*work+heat;b.du+=A[j]*work+heat;
    a.dheat+=heat;b.dheat+=heat;
   }
   V force=r*f;a.a+=force;b.a-=force;
  }
  if(relax)for(auto&p:s)p.a-=p.v*1.6;
 }
 // Explicit midpoint. reevaluate accepted state for the next call/diagnostics.
 void step(State&s,double dt,bool relax=false)const{
  State mid=s;
  for(size_t i=0;i<s.size();i++){auto&p=mid[i];auto&q=s[i];p.x+=q.v*(dt*.5);p.v+=q.a*(dt*.5);p.u+=dt*.5*q.du;}
  eval(mid,relax);
  for(size_t i=0;i<s.size();i++){auto&p=s[i];auto&q=mid[i];p.x+=q.v*dt;p.v+=q.a*dt;p.u+=q.du*dt;p.heat+=q.dheat*dt;}
  eval(s,relax);
 }
};
double inverse(int i,int base){double v=0,d=1;while(i){d/=base;v+=(i%base)*d;i/=base;}return v;}
State star(int n,const Sim&sim){
 // n=3/2 Lane-Emden mass coordinate, integrated as y=theta, w=-xi^2 theta'.
 double xi=.001,y=1-xi*xi/6,w=xi*xi*xi/3,dx=.001;
 vector<double>M{0},R{0};
 while(y>0){double ym=y-.5*dx*w/(xi*xi),wm=w+.5*dx*xi*xi*std::pow(y,1.5),xm=xi+.5*dx;
  y-=dx*wm/(xm*xm);w+=dx*xm*xm*std::pow(std::max(0.,ym),1.5);xi+=dx;M.push_back(w);R.push_back(xi);}
 State s; V com;
 for(int i=0;i<n;i++){double mass=(i+.5)/n*w;size_t j=std::lower_bound(M.begin(),M.end(),mass)-M.begin();
  double rad=(R[j-1]+(R[j]-R[j-1])*(mass-M[j-1])/(M[j]-M[j-1]))/xi;
  double z=2*inverse(i+1,2)-1,az=2*pi*inverse(i+1,3),l=sqrt(1-z*z);
  V x={rad*l*cos(az),rad*l*sin(az),rad*z};s.push_back(P{x,{},{}});com+=x;}
 for(auto&p:s)p.x-=com*(1./n);
 sim.eval(s,true);
 for(int j=0;j<800;j++)sim.step(s,.0125,true); // damp to an isolated equilibrium, IC ONLY
 for(auto&p:s){p.v={};p.heat=0;}sim.eval(s);return s;
}
double quant(vector<double> a,double q){std::sort(a.begin(),a.end());return a.at((size_t)((a.size()-1)*q));}
struct Metrics {double t,E,U,K,W,maxD,r90,heat,core,p,L;};
Metrics diag(const State&s,const Sim&sim,double t,const vector<int>&ids={}){
 V p,L,x,c1,c2;double u=0,k=0,w=0,heat=0,D=0;vector<double>r;
 for(auto&b:s)x+=b.x*(1./s.size());
 for(auto&b:s){r.push_back((b.x-x).len());k+=.5*sim.m*b.v.dot(b.v);w+=.5*sim.m*b.phi;u+=sim.m*b.u;
  p+=b.v*sim.m;L+=b.x.cross(b.v)*sim.m;D=std::max(D,b.rho);heat+=sim.m*b.heat;}
 for(int i:ids){c1+=s[i].x*(1./ids.size());c2+=s[i+s.size()/2].x*(1./ids.size());}
 return{t,u+k+w,u,k,w,D,quant(r,.90),heat,(c1-c2).len(),p.len(),L.len()};
}
void row(std::ofstream&f,Metrics a){f<<a.t<<","<<a.E<<","<<a.U<<","<<a.K<<","<<a.W<<","<<a.maxD<<","<<a.r90<<","<<a.heat<<","<<a.core<<","<<a.p<<","<<a.L<<"\n";}
void floats(std::ofstream&f,const State&s){for(auto&p:s)for(auto z:{p.x.x,p.x.y,p.x.z,p.rho,p.u}){float v=z;uint32_t b;static_assert(sizeof(v)==4);std::memcpy(&b,&v,4);for(int i=0;i<4;i++)f.put((b>>(i*8))&255);}}
struct Components{int largest=0,a=0,b=0,denseGroups=0;};
Components structure(const State&s,const Sim&sim){
 int n=s.size();double peak=0;for(auto&p:s)peak=std::max(peak,p.rho);
 auto groups=[&](double threshold){vector<int>flag(n);vector<vector<int>>gs;
  for(int i=0;i<n;i++)if(!flag[i]&&s[i].rho>=threshold){vector<int>g{i};flag[i]=1;
   for(size_t j=0;j<g.size();j++)for(int k=0;k<n;k++)if(!flag[k]&&s[k].rho>=threshold&&(s[g[j]].x-s[k].x).len()<1.5*sim.h){g.push_back(k);flag[k]=1;}
   gs.push_back(g);}return gs;};
 Components c;for(auto&g:groups(.25*peak))if(g.size()>=size_t(.03*n))c.denseGroups++;
 for(auto g:groups(0)){// Connected component, then iteratively prune positive specific kinetic+thermal+potential.
  for(;;){V v;for(int i:g)v+=s[i].v*(1./g.size());vector<int>keep;
   for(int i:g){double phi=0;for(int j:g)if(i!=j){V r=s[i].x-s[j].x;phi-=sim.m/sqrt(r.dot(r)+sim.eps*sim.eps);}
    V dv=s[i].v-v;if(.5*dv.dot(dv)+s[i].u+phi<0)keep.push_back(i);}
   if(keep.size()==g.size())break;g.swap(keep);}
  if((int)g.size()>c.largest){c.largest=g.size();c.a=0;for(int i:g)c.a+=(i<n/2);c.b=c.largest-c.a;}}
 return c;
}
int main(int ac,char**av){try{
 if(ac<2)throw std::runtime_error("solver output-directory [particles per star] [step dt]");
 const auto start=std::chrono::steady_clock::now();std::filesystem::path out=av[1];int n=ac>2?std::stoi(av[2]):256;
 double requested=ac>3?std::stod(av[3]):.008;int stride=std::lround(.16/requested);if(n<64||stride<1||std::abs(stride*requested-.16)>1e-8)throw std::runtime_error("n>=64, dt divides 0.16");double dt=.16/stride;
 std::filesystem::create_directories(out);Sim sim(n);State base=star(n,sim),is=base;
 vector<int> idx(n);std::iota(idx.begin(),idx.end(),0);std::sort(idx.begin(),idx.end(),[&](int a,int b){return base[a].rho>base[b].rho;});idx.resize(n/8);
 const char*head="t,E,U,K,W,peak_density,r90,viscous_heat,tagged_core_sep,linear_momentum,angular_momentum\n";
 std::ofstream ctl(out/"isolated.csv");ctl<<std::setprecision(12)<<head;std::ofstream csv(out/"diagnostics.csv");csv<<std::setprecision(12)<<head;
 for(int k=0;k<=25*stride;k++){if(!(k%stride))row(ctl,diag(is,sim,k*dt));if(k<25*stride)sim.step(is,dt);}
 State s=base;const double sep=3.2,speed=.30;
 for(auto&p:s){p.x.x-=sep/2;p.v.x=speed;}
 for(auto p:base){p.x=p.x*(-1);p.x.x+=sep/2;p.v.x=-speed;s.push_back(p);}
 sim.eval(s);std::ofstream binary(out/"frames.bin",std::ios::binary);std::ofstream structs(out/"structures.csv");
 structs<<"t,dense_components,bound_largest,from_a,from_b\n";
 for(int k=0;k<=80*stride;k++){if(!(k%stride)){double t=k*dt;auto d=diag(s,sim,t,idx);row(csv,d);floats(binary,s);
    if(!(k%(stride*5))){auto c=structure(s,sim);structs<<t<<","<<c.denseGroups<<","<<c.largest<<","<<c.a<<","<<c.b<<"\n";}}
   if(k<80*stride)sim.step(s,dt);}
 std::ofstream meta(out/"replay.json");meta<<std::setprecision(12)<<"{\n  \"version\":1, \"n\":"<<2*n<<", \"frames\":81, \"dt\":0.16, \"duration\":12.8,\n  \"fields\":[\"x\",\"y\",\"z\",\"rho\",\"u\"], \"binary\":\"frames.bin\", \"initialSeparation\":3.2, \"smoothingLength\":"<<sim.h<<", \"softening\":"<<sim.eps<<", \"particleMass\":"<<sim.m<<", \"solverStep\":"<<dt<<", \"gamma\":1.6666666666667, \"units\":\"G=M_star=R_nominal=1; time in sqrt(R_nominal^3/(G M_star))\", \"case\":\"equal-mass bound head-on Newtonian gas stars\"\n}\n";
 if(!csv||!ctl||!meta||!binary||!structs)throw std::runtime_error("output write failed");std::cout<<"complete: "<<n<<" gas elements per star; dt="<<dt<<" elapsed_seconds="<<std::chrono::duration<double>(std::chrono::steady_clock::now()-start).count()<<"\n";
 }catch(std::exception&e){std::cerr<<e.what()<<"\n";return 1;}}
