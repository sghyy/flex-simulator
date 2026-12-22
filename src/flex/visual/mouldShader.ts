// Diffuse light and specular reflections are evaluated separately so a
// dark cavity still has a readable edge. All dimensions are local millimetres.
export const shadeMould = /* glsl */ `
    float upM=clamp((objectHeight)/mouldResponse.w,0.,1.);
    // Use millimetres from the mouth for the upper fade; normalised
    // depth alone moves almost all shading out of view inside deep wells.
    float poolM=1.-exp(-max(0.,1.-upM)*mouldResponse.w*168.);
    float cavityM=mix(.88,.43+1.14*poolM,mouldResponse.x);
    float aoM=dot(bakedM.rg,vec2(.24,.29))*cavityM*mouldResponse.y;
    float mouldLight=1.-min(.56,aoM);
    // First diffuse return, preserving the tint of the mould. No fixed neighbour or deck illumination.
    mouldLight+=mouldResponse.y*min(.16,bakedM.b*.68);
    // Project into the same light footprint as the deck. Compare fragment
    // height with the highest occluder, with a soft contact bias for thin walls.
    float shadeM=0.;
    if(hasProjection){
      vec2 atM=emitterM.xz+(xyzM.xz-emitterM.xz)*emitterM.y/max(.01,emitterM.y-xyzM.y);
      vec2 linkM=(atM*vec2(1.,-1.)+.03)/.57;
      // The work light is a strip. Increase penumbra with distance
      // from the lip and keep the first millimetre crisp.
      float spanM=smoothstep(.001,.031,max(0.,mouldResponse.w-objectHeight));
      vec2 ocM=textureLod(casterM,linkM,1.2+1.9*spanM).rg;
      float deltaM=.12*ocM.g-xyzM.y;
      shadeM=ocM.r*smoothstep(.0009,.0065+.024*spanM,deltaM);
    }

`
export const spotVisibility = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
  if(receiveShadow){
    IncidentLight beamM;
    SpotLightShadow shadowM;
    float weightM, occM, energyM=0., lossM=0.;
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
      getSpotLightInfo(spotLights[ i ],-vViewPosition,beamM);
      shadowM=spotLightShadows[ i ];
      weightM=dot(beamM.color,vec3(.2126,.7152,.0722))*(.58+.42*max(0.,dot(normal,beamM.direction)));
      weightM*=spotLights[ i ].coneCos>.85?.075:1.;
      occM=getShadow(spotShadowMap[ i ],shadowM.shadowMapSize,shadowM.shadowIntensity,
        shadowM.shadowBias,shadowM.shadowRadius,vSpotLightCoord[ i ]);
      if(spotLights[ i ].coneCos<.85)occM*=1.-shadeM;
      energyM+=weightM;
      lossM+=weightM*(1.-occM);
    }
    #pragma unroll_loop_end
    // Proxy diffuse source for the light already represented by the studio probe.
    mouldLight*=1.+mouldResponse.z*(.035*energyM-.58*lossM)/(.48+energyM);
  }
#endif
`
export const diffusingPP = /* glsl */ `
 PhysicalMaterial material;
 vec2 plane=vec2(dot(pM,vec3(1.,.31,.71)),dot(pM,vec3(-.18,.99,.57)));
 vec4 aM=texture2D(grainM,plane/79.)-.5;
 vec4 bM=texture2D(grainM,vec2(plane.y,-plane.x)/24.)-.5;
 float noiseM=texture2D(grainM,plane/13.).b-.5;
 float flowM=aM.r+.32*bM.r;
 float haze=saturate(.5+.59*aM.g+.48*flowM+.25*bM.g);
 float thick=saturate(shapeM.x*1.34);
 float bend=shapeM.y,seat=shapeM.z;
 float micro=aM.a*.65+bM.a*.35;
 float roughM=clamp(.247+.13*micro+.064*(haze-.5)+noiseM*.039-.062*bend,.152,.38);
 vec3 eye=normalize(vViewPosition);
 float nv=saturate(dot(normal,eye)),edge=1.-nv;
 vec3 irradianceM=ambientLightColor;
 vec3 reflected=vec3(0.);
 #ifdef USE_ENVMAP
   irradianceM+=getIBLIrradiance(normal);
   reflected=getIBLRadiance(eye,normal,roughM);
 #endif
 #if NUM_HEMI_LIGHTS > 0
   for(int i=0;i<NUM_HEMI_LIGHTS;++i){
     irradianceM+=mix(hemisphereLights[i].groundColor,hemisphereLights[i].skyColor,dot(normal,hemisphereLights[i].direction)*.5+.5);
   }
 #endif
 #if NUM_DIR_LIGHTS > 0
   for(int i=0;i<NUM_DIR_LIGHTS;++i){
     irradianceM+=directionalLights[i].color*saturate(dot(normal,directionalLights[i].direction));
   }
 #endif
 vec3 ray=transformNormalByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
 vec2 delta=abs(vec2(dot(ray,vec3(.92,.12,.392)),dot(ray,vec3(.81,-.27,-.586))));
 vec2 widths=vec2(.04,.116)+vec2(.17,.30)*roughM;
 vec2 aa=widths+.69*fwidth(delta);
 vec2 bands=widths/aa*(1.-smoothstep(vec2(0.),aa,delta));
 float glint=dot(bands,vec2(.94,.5))*(1.-smoothstep(.58,.98,abs(ray.y)));
 float height=saturate(pM.y/sizeM.z);
 float sideM=1.-smoothstep(.6,.94,abs(dot(normal,viewMatrix[1].xyz)));
 float floorM=(1.-smoothstep(.02,.5,height))*sideM;
 float wallShade=mix(1.,.568+.232*smoothstep(.225,1.01,height),biasM.z);
 // Wide ceiling diffuser and a narrow softbox. Integrated over the pixel
 // footprint to prevent subpixel ribs flashing on small camera movements.
 vec2 room=abs(vec2(dot(ray,vec3(.93,.1,-.36))-.16,abs(ray.y)-.62));
 vec2 beam=vec2(.012,.028)+roughM*vec2(.215,.43);
 vec2 den=beam+.86*fwidth(room);
 vec2 softbox=beam/den*(1.-smoothstep(.06*den,den,room));
 float streak=dot(softbox,vec2(.83,.37));
 // A moving highlight across the near vertical face. Taper the edges
 // in reflected angle, soften on the rolled corners and at lower LOD.
 float line=abs(dot(ray,vec3(.866,.066,.496))+.008*flowM);
 float lineWidth=.026+.104*roughM;
 float span=lineWidth+.68*fwidth(line);
 float shine=(1.-smoothstep(.12*span,span,line))*lineWidth/span;
 shine+=.32*(1.-smoothstep(.0,span*2.35,line));
 shine*=sideM*(1.-biasM.z*.84)*(.54+.46*smoothstep(.01,.81,height));
 streak+=shine*1.46;
 float fresnel=.057+.265*pow(edge,4.);
 vec3 refl=reflected*fresnel+(glint*.288+streak*.395)*vec3(.965,1.01,1.053);
 refl=glossM*(1.+.37*bend-.32*micro)*refl/(1.+1.33*max(max(refl.r,refl.g),refl.b));
 vec3 direct=vec3(1.,.90466,.66539)*(irradianceM*.282+vec3(.205,.203,.196));
 vec3 soft=vec3(.89,.827,.674)*(.96+.102*haze+.065*bend);
 vec3 body=mix(direct,soft,.225+.164*thick+.09*haze)*biasM.w;
 // A pale ivory mass with a small cool return from the metal deck. Keep
 // recesses lighter than a black AO multiplier would make them.
 float occlusionM=seat*mix(.065,.235,biasM.z);
 float mood=mix(.979,.792+.134*height,sideM);
 body*=wallShade*mood*(1.-occlusionM)*(1.+.096*flowM+.024*noiseM+.06*bend);
 body=mix(body,dot(body,vec3(.21,.72,.07))*vec3(.899,.974,1.11),floorM*.48);
 body=mix(body,body*vec3(1.032,1.,.943),haze);
 #ifndef USE_TRANSMISSION
   vec2 loc=abs(pM.xz+vec2(-sizeM.x,sizeM.y));
   float front=step(loc.x/sizeM.x,loc.y/sizeM.y);
   float axis=mix(loc.y,loc.x,front);
   float count=mix(gridM.y,gridM.x,front);
   float pitch=max(.1,mix(gridM.w,gridM.z,front));
   float d=pitch*abs(fract(axis/pitch+.5*mod(count,2.)+.5)-.5);
   float fw=max(.02,fwidth(axis));
   float penumbra=.98+.54*fw+.74*(1.-height);
   float bar=(1.-smoothstep(.0,penumbra,d))*(1.-smoothstep((count-1.)*.5*pitch-1.,(count-1.)*.5*pitch+.6,axis))*step(1.5,count);
   float tall=sideM*smoothstep(.05,.21,height)*(1.-smoothstep(.885,.98,height));
   float junction=smoothstep(.84,.984,height)+1.-smoothstep(.035,.115,height);
   body*=1.-tall*(.169*bar+.039)-.087*sideM*junction;
   body+=vec3(.015,.019,.024)*sideM;
   body*=1.-.095*sideM*(1.-smoothstep(0.,.045,height));
   refl+=sideM*vec3(.135,.148,.166)*smoothstep(.92,.996,height);
 #endif
 // Only trim positive yellow chroma in the body. Keep luminance, cool
 // highlights and deck return, optical coverage and refraction separate.
 float warmMix=(.32)*smoothstep(0.,.045,body.r-body.b);
 body=mix(body,vec3(dot(body,vec3(.2126,.7152,.0722))),warmMix);
 float alphaM=clamp(biasM.x+.071*thick+.17*(haze-.5)+.055*edge*edge+.047*bend,.8,.992);
 // Fog through the walls stays neutral near the deck. Limit colour pickup
 // from adjacent metal and retain highlights on the rolled edges.
 float fogM=saturate(.34+.42*haze+.22*thick+.09*edge);
 refl+=vec3(.052,.059,.071)*floorM*(.75+.25*glint);
 body*=mouldLight;
 vec3 outgoingLight=body+refl+totalEmissiveRadiance;
 #ifdef USE_TRANSMISSION
   material.transmissionAlpha=1.;
   vec2 uvM=screenM.xy/screenM.w*.5+.5;
   vec3 rear=textureLod(transmissionSamplerMap,uvM,biasM.y+fogM*1.73).rgb;
   rear=mix(rear,soft,fogM*.42);
   outgoingLight=mix(rear,body,alphaM)+refl+totalEmissiveRadiance;

 #else
   diffuseColor.a*=mix(.984,alphaM,sideM);
 #endif
 #include <opaque_fragment>
`
export const clearPlastic = /* glsl */ `
 PhysicalMaterial material;
 material.roughness=clamp(roughnessFactor,.082,.6);
 vec3 mouldEye=normalize(vViewPosition);
 float mouldNdV=saturate(dot(normal,mouldEye));
 vec3 mouldIrr=ambientLightColor;
 vec3 mouldReflection=vec3(0.);
 #ifdef USE_ENVMAP
   mouldIrr+=getIBLIrradiance(normal);
   mouldReflection=getIBLRadiance(mouldEye,normal,material.roughness);
 #endif
 #if NUM_HEMI_LIGHTS > 0
   for(int i=0;i<NUM_HEMI_LIGHTS;++i){
     mouldIrr+=mix(hemisphereLights[i].groundColor,hemisphereLights[i].skyColor,dot(normal,hemisphereLights[i].direction)*.5+.5);
   }
 #endif
 #if NUM_DIR_LIGHTS > 0
   for(int i=0;i<NUM_DIR_LIGHTS;++i){
     mouldIrr+=directionalLights[i].color*saturate(dot(normal,directionalLights[i].direction));
   }
 #endif
 vec3 totalDiffuse=diffuseColor.rgb*(mouldIrr*.395+vec3(.188,.192,.195));
 vec3 rayM=transformNormalByInverseViewMatrix(reflect(-mouldEye,normal),viewMatrix);
 vec2 dM=abs(vec2(dot(rayM,vec3(.92,.12,.392)),dot(rayM,vec3(.81,-.27,-.586))));
 vec2 wM=vec2(.048,.133)+vec2(.24,.41)*material.roughness;
 vec2 rM=wM+.72*fwidth(dM);
 vec2 hM=wM/rM*(1.-smoothstep(vec2(.0),rM,dM));
 float winM=dot(hM,vec2(1.,.41))*(1.-smoothstep(.58,.98,abs(rayM.y)));
 float fresM=.05+.41*pow(1.-mouldNdV,4.);
 vec3 mouldRef=fresM*mouldReflection;
 vec3 outgoingLight=totalDiffuse+mouldRef/(1.+.85*mouldRef)+totalEmissiveRadiance+vec3(.965,.98,1.)*winM*(.103+.18*optOptM.y+.053*(1.-mouldNdV));

  vec3 eyeM=normalize(vViewPosition);
  float ndvM=saturate(dot(normal,eyeM));
  float edgeM=1.-ndvM;
  float sideM=1.-smoothstep(.6,.96,abs(dot(normal,viewMatrix[1].xyz)));
  float bendM=shapeM.y;
  float rootM=shapeM.z;
  float thickM=clamp(shapeM.x*2.6,.08,2.6);
  float densityM=optFaceM.y*(.73+.47*thickM+.15*bendM+.23*rootM);
  // Approximate a short path in an absorbing, scattering wall. Effective
  // extinction is fitted, and the second term adds locally scattered light.
  float opticalPathM=densityM*(1.+edgeM*edgeM*.68);
  float fogM=1.-exp2(-optResinM.x*opticalPathM*1.52);
  float filmM=1.-exp2(-optFaceM.x*(.71+.36*opticalPathM));
  filmM+=optTintM.w*smoothstep(.6,.96,dot(normal,viewMatrix[1].xyz));
  filmM+= (1.-filmM)*(.76*edgeM*edgeM+.19*bendM+.58*fogM);
  filmM=clamp(filmM,.09,.981);
  float darkM=(1.-optResinM.y*edgeM*.91)*(1.-rootM*(.28+.19*optResinM.y));
  vec3 bodyM=totalDiffuse*optTintM.rgb*optFaceM.z*darkM;
  float YM=dot(totalDiffuse,vec3(.21,.72,.07));
  vec3 scatterM=mix(vec3(YM),vec3(.78),.36)*(.56+.09*bendM);
  bodyM=mix(bodyM,scatterM,fogM*.8);
  vec3 refM=max(outgoingLight-totalDiffuse,vec3(0.));
  float peakM=max(max(refM.r,refM.g),refM.b);
  float lobeM=optFaceM.w*(.86+.46*bendM+.12*edgeM+.22*optOptM.y)/(1.+1.92*peakM);
  float coverM=min(.989,filmM+peakM*lobeM*(1.-filmM));
  vec3 surfaceM=bodyM*mouldLight*filmM+refM*lobeM;
  float fadeM=diffuseColor.a;
  #ifdef USE_TRANSMISSION
    material.transmissionAlpha=1.;
    vec2 uvM=screenM.xy/screenM.w*.5+.5;
    vec2 sizeM=max(transmissionSamplerSize,vec2(1.));
    vec2 boundaryM=min(uvM,1.-uvM)*sizeM;
    float marginM=smoothstep(1.,13.,min(boundaryM.x,boundaryM.y));
    float etaM=optResinM.z;
    float slopeM=1.-etaM*ndvM*inversesqrt(max(.1,1.-etaM*etaM*(1.-ndvM*ndvM)));
    vec2 footprintM=pxM/max(screenM.w,.001);
    vec2 offsetM=normal.xy*min(vec2(5.3)/sizeM,footprintM*slopeM*thickM*(1.+.5*bendM))*marginM;
    float blurM=clamp(optOptM.x+.58*(thickM-.65)+.42*fogM+.40*log2(max(.15,footprintM.y*sizeM.y)),.65,3.82);
    vec3 centreM=textureLod(transmissionSamplerMap,uvM,0.).rgb;
    vec3 sampleM=textureLod(transmissionSamplerMap,uvM+offsetM,blurM*marginM).rgb;
    vec3 diffM=abs(centreM-sampleM);
    float jumpM=max(max(diffM.r,diffM.g),diffM.b);
    float chromaM=max(max(centreM.r,centreM.g),centreM.b)-min(min(centreM.r,centreM.g),centreM.b);
    float haloM=max(max(sampleM.r,sampleM.g),sampleM.b)-min(min(sampleM.r,sampleM.g),sampleM.b);
    float safeM=marginM*(1.-smoothstep(.32,.83,jumpM))*(1.-.94*smoothstep(.075,.32,max(chromaM,haloM)));
    vec3 behindM=mix(centreM,sampleM,safeM);
    outgoingLight=surfaceM+(1.-coverM)*behindM;
    diffuseColor.a=fadeM;
  #else
    outgoingLight=surfaceM/coverM;
    diffuseColor.a=coverM*fadeM;
  #endif
  #include <opaque_fragment>
`
