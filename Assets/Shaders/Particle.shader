// 날씨 입자(비·눈). 텍스처 없이 UV 로 모양을 만든다: _Shape 0 = 둥근 눈송이, 1 = 가늘고 긴 빗줄기.
Shader "Blackout/Particle"
{
    Properties
    {
        _Tint ("Tint", Color) = (0.8, 0.9, 1, 0.6)
        _Shape ("Shape (0 flake, 1 streak)", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+10" }
        Pass
        {
            Name "Particle"
            Tags { "LightMode" = "UniversalForward" }
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Tint;
                float _Shape;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; half4 color : COLOR; };
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; half4 color : COLOR; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.uv = v.uv * 2.0 - 1.0;
                o.color = v.color;
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                float flake = saturate(1.0 - length(i.uv));
                float streak = saturate(1.0 - abs(i.uv.x) * 3.0) * saturate(1.0 - abs(i.uv.y));
                float a = lerp(flake * flake, streak, _Shape);
                return half4(_Tint.rgb * i.color.rgb, a * _Tint.a * i.color.a);
            }
            ENDHLSL
        }
    }
}
