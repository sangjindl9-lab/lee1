// 더하기 합성 빛: 가로등이 바닥에 떨어뜨리는 빛, 설비 표시 고리 등.
// _UsePower 가 1이면 그 자리의 전력 상태와 밤낮에 따라 켜지고 꺼진다.
Shader "Blackout/Glow"
{
    Properties
    {
        _Tint ("Tint", Color) = (1, 0.8, 0.5, 1)
        _Intensity ("Intensity", Float) = 1
        _Shape ("Shape (0 disc, 1 ring)", Float) = 0
        _UsePower ("Use Power Map", Float) = 1
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
        Pass
        {
            Name "Glow"
            Tags { "LightMode" = "UniversalForward" }
            Blend One One
            ZWrite Off
            Cull Off
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Tint;
                float _Intensity;
                float _Shape;
                float _UsePower;
            CBUFFER_END

            TEXTURE2D(_BO_PowerMap); SAMPLER(sampler_BO_PowerMap);
            float4 _BO_PowerRect;
            float _BO_Night;

            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; float amount : TEXCOORD1; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.uv = v.uv * 2.0 - 1.0;
                float3 origin = TransformObjectToWorld(float3(0, 0, 0));
                float2 puv = (origin.xz - _BO_PowerRect.xy) * _BO_PowerRect.zw;
                float power = SAMPLE_TEXTURE2D_LOD(_BO_PowerMap, sampler_BO_PowerMap, puv, 0).r;
                o.amount = lerp(1.0, smoothstep(0.02, 0.25, power) * _BO_Night, _UsePower);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float r = length(i.uv);
                float disc = saturate(1.0 - r);
                disc = disc * disc;
                float ring = smoothstep(0.62, 0.78, r) * (1.0 - smoothstep(0.86, 1.0, r));
                float a = lerp(disc, ring, _Shape);
                return half4(_Tint.rgb * (a * _Intensity * i.amount), 1);
            }
            ENDHLSL
        }
    }
}
