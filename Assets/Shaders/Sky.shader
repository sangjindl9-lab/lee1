// 하늘: 지평선에서 천정으로 가는 그러데이션, 밤에는 별. 카메라 뒤 먼 곳에 큰 구로 그린다.
Shader "Blackout/Sky"
{
    Properties
    {
        _Horizon ("Horizon", Color) = (0.1, 0.16, 0.26, 1)
        _Zenith ("Zenith", Color) = (0.01, 0.02, 0.05, 1)
        _Stars ("Stars", Float) = 1
    }
    SubShader
    {
        Tags { "RenderType" = "Background" "RenderPipeline" = "UniversalPipeline" "Queue" = "Background" }
        Pass
        {
            Name "Sky"
            Tags { "LightMode" = "UniversalForward" }
            ZWrite Off
            Cull Front
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Horizon;
                half4 _Zenith;
                float _Stars;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 dir : TEXCOORD0; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.dir = v.positionOS.xyz;
                return o;
            }

            float hash(float3 p)
            {
                p = frac(p * 0.3183099 + 0.1);
                p *= 17.0;
                return frac(p.x * p.y * p.z * (p.x + p.y + p.z));
            }

            half4 frag(Varyings i) : SV_Target
            {
                float3 d = normalize(i.dir);
                float t = saturate(d.y * 1.6 + 0.12);
                half3 c = lerp(_Horizon.rgb, _Zenith.rgb, pow(t, 0.6));
                float3 cell = floor(d * 140.0);
                float star = step(0.9965, hash(cell)) * saturate(d.y * 3.0);
                c += star * _Stars * (0.5 + 0.5 * hash(cell + 7.0));
                return half4(c, 1);
            }
            ENDHLSL
        }
    }
}
