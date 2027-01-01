// BLACKOUT 도시 셰이더(URP).
// 아틀라스 × 정점 색으로 칠하고, 정점 알파를 그늘(AO)로 쓴다. 창문·가로등·간판의 불빛은 UV1 로 구분하며,
// 전기가 들어왔는지는 도시 전체를 덮는 '전력 지도' 텍스처에서 건물 위치로 읽는다. 그래서 재질 하나로 도시 전체를 그린다.
Shader "Blackout/CityLit"
{
    Properties
    {
        _BaseMap ("Atlas", 2D) = "white" {}
        _MaskMap ("Mask (R metallic, A smoothness)", 2D) = "black" {}
        _WindowIntensity ("Window Intensity", Float) = 3.2
        _LightIntensity ("Light Intensity", Float) = 4.0
        _Occupancy ("Lit Window Ratio", Range(0, 1)) = 0.62
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
            float4 _MaskMap_ST;
            float _WindowIntensity;
            float _LightIntensity;
            float _Occupancy;
        CBUFFER_END
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            TEXTURE2D(_MaskMap); SAMPLER(sampler_MaskMap);
            TEXTURE2D(_BO_PowerMap); SAMPLER(sampler_BO_PowerMap);
            float4 _BO_PowerRect;   // xy: 지도 왼쪽 아래(월드 xz), zw: 1/크기
            float _BO_Night;        // 0 낮, 1 밤(불 켜는 정도)

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 color : COLOR;
                float2 uv : TEXCOORD0;
                float2 uv1 : TEXCOORD1;
                float2 uv2 : TEXCOORD2;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                float2 uv : TEXCOORD2;
                half4 color : TEXCOORD3;
                float4 em : TEXCOORD4;      // 씨앗, 종류, uv2.xy
                float4 misc : TEXCOORD5;    // 안개, 전력, 건물 난수
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            float Hash(float n) { return frac(sin(n) * 43758.5453); }

            Varyings vert(Attributes v)
            {
                Varyings o = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(v);
                UNITY_TRANSFER_INSTANCE_ID(v, o);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                VertexPositionInputs p = GetVertexPositionInputs(v.positionOS.xyz);
                o.positionCS = p.positionCS;
                o.positionWS = p.positionWS;
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.uv = v.uv;
                o.color = v.color;
                o.em = float4(v.uv1, v.uv2);
                float3 origin = TransformObjectToWorld(float3(0, 0, 0));
                float2 puv = (origin.xz - _BO_PowerRect.xy) * _BO_PowerRect.zw;
                float power = SAMPLE_TEXTURE2D_LOD(_BO_PowerMap, sampler_BO_PowerMap, puv, 0).r;
                o.misc = float4(ComputeFogFactor(p.positionCS.z), power, Hash(dot(origin.xz, float2(12.9898, 78.233))), 0);
                return o;
            }

            half3 Emission(float4 em, half3 albedo, float power, float objRand)
            {
                float seed = em.x, kind = em.y;
                if (kind < 0.12) return half3(0, 0, 0);
                if (kind < 0.37)
                {
                    // 창문: 창마다 켜질 확률·켜지는 순서·빛 색이 다르다
                    float h1 = Hash(seed * 91.7 + objRand * 17.0);
                    float h2 = Hash(seed * 37.3 + objRand * 5.0);
                    float h3 = Hash(seed * 13.1 + objRand * 29.0);
                    float on = step(h1, _Occupancy) * step(h2, power * 1.02 - 0.01) * _BO_Night;
                    half3 warm = half3(1.0, 0.70, 0.40), neutral = half3(1.0, 0.88, 0.72), cool = half3(0.72, 0.86, 1.0);
                    half3 tone = h3 < 0.55 ? warm : (h3 < 0.85 ? neutral : cool);
                    float blind = frac(h3 * 7.3) * 0.55;                    // 블라인드가 내려온 만큼 어둡다
                    float shade = em.w > 1.0 - blind ? 0.45 : 1.0;
                    float grad = 0.6 + 0.4 * smoothstep(0.0, 1.0, em.w);
                    return tone * (on * shade * grad * _WindowIntensity * (0.75 + 0.5 * h2));
                }
                if (kind < 0.62)
                {
                    // 가로등·간판·신호등: 전기가 들어오면 켜진다
                    float on = smoothstep(0.02, 0.25, power) * max(_BO_Night, 0.3);
                    return albedo * (on * em.z * _LightIntensity);
                }
                // 자체 전원 등(차량·경고등): 정전과 무관. em.w 가 1이면 계속 켜지고 아니면 깜빡인다
                float blink = em.w > 0.5 ? 1.0 : step(0.5, frac(_Time.y * 0.9 + seed));
                return albedo * (blink * em.z * _LightIntensity * max(_BO_Night, 0.35));
            }

            half4 frag(Varyings i) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(i);
                half4 tex = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv);
                half4 mask = SAMPLE_TEXTURE2D(_MaskMap, sampler_MaskMap, i.uv);
                half3 albedo = tex.rgb * i.color.rgb;

                InputData inputData = (InputData)0;
                inputData.positionWS = i.positionWS;
                inputData.normalWS = normalize(i.normalWS);
                inputData.viewDirectionWS = GetWorldSpaceNormalizeViewDir(i.positionWS);
                #if defined(_MAIN_LIGHT_SHADOWS) || defined(_MAIN_LIGHT_SHADOWS_CASCADE)
                inputData.shadowCoord = TransformWorldToShadowCoord(i.positionWS);
                #else
                inputData.shadowCoord = float4(0, 0, 0, 0);
                #endif
                inputData.fogCoord = i.misc.x;
                inputData.bakedGI = SampleSHPixel(half3(0, 0, 0), inputData.normalWS);
                inputData.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);
                inputData.shadowMask = half4(1, 1, 1, 1);

                SurfaceData s = (SurfaceData)0;
                s.albedo = albedo;
                s.metallic = mask.r;
                s.specular = half3(0, 0, 0);
                s.smoothness = mask.a;
                s.occlusion = i.color.a;
                s.alpha = 1;
                s.normalTS = half3(0, 0, 1);
                s.emission = Emission(i.em, albedo, i.misc.y, i.misc.z);

                half4 c = UniversalFragmentPBR(inputData, s);
                c.rgb = MixFog(c.rgb, inputData.fogCoord);
                return half4(c.rgb, 1);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ZWrite On
            ZTest LEqual
            ColorMask 0

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            float3 _LightDirection;
            float3 _LightPosition;

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings { float4 positionCS : SV_POSITION; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                UNITY_SETUP_INSTANCE_ID(v);
                float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
                float3 normalWS = TransformObjectToWorldNormal(v.normalOS);
                #if _CASTING_PUNCTUAL_LIGHT_SHADOW
                float3 lightDirectionWS = normalize(_LightPosition - positionWS);
                #else
                float3 lightDirectionWS = _LightDirection;
                #endif
                float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, lightDirectionWS));
                #if UNITY_REVERSED_Z
                positionCS.z = min(positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #else
                positionCS.z = max(positionCS.z, UNITY_NEAR_CLIP_VALUE);
                #endif
                o.positionCS = positionCS;
                return o;
            }

            half4 frag(Varyings i) : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing

            struct Attributes { float4 positionOS : POSITION; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings { float4 positionCS : SV_POSITION; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                UNITY_SETUP_INSTANCE_ID(v);
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                return o;
            }

            half4 frag(Varyings i) : SV_Target { return 0; }
            ENDHLSL
        }
    }
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
