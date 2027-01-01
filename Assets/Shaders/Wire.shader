// 전선 셰이더: 어두운 전선 위로, 전기가 흐르면 빛의 점들이 전원에서 부하 쪽으로 달려간다.
Shader "Blackout/Wire"
{
    Properties
    {
        _Color ("Wire Color", Color) = (0.06, 0.07, 0.08, 1)
        _FlowColor ("Flow Color", Color) = (0.16, 0.84, 1, 1)
        _Flow ("Flow Amount", Range(0, 1)) = 0
        _Dash ("Dash Length (m)", Float) = 7
        _Speed ("Speed (m/s)", Float) = 14
        _Glow ("Glow", Float) = 5
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }
        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #include_with_pragmas "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Fog.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Color;
                half4 _FlowColor;
                float _Flow;
                float _Dash;
                float _Speed;
                float _Glow;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; half3 normalWS : TEXCOORD0; float2 uv : TEXCOORD1; float fog : TEXCOORD2; };

            Varyings vert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.uv = v.uv;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 frag(Varyings i) : SV_Target
            {
                half3 n = normalize(i.normalWS);
                Light light = GetMainLight();
                half3 lit = _Color.rgb * (SampleSHPixel(half3(0, 0, 0), n) + light.color * saturate(dot(n, light.direction)));
                float wave = frac(i.uv.x / _Dash - _Time.y * _Speed / _Dash);
                float pulse = smoothstep(0.55, 1.0, wave) * (1.0 - smoothstep(0.96, 1.0, wave));
                half3 c = lit + _FlowColor.rgb * (_Flow * (0.22 + pulse * _Glow));
                c = MixFog(c, i.fog);
                return half4(c, 1);
            }
            ENDHLSL
        }
    }
}
