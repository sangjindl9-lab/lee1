using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.EnhancedTouch;
using Touch = UnityEngine.InputSystem.EnhancedTouch.Touch;

namespace Blackout.CameraControl
{
    /// <summary>
    /// 미니어처 도시를 내려다보는 카메라. 한 손가락 끌기로 이동, 두 손가락 벌리기로 확대·축소, 두 손가락 비틀기로 회전한다.
    /// 마우스는 왼쪽 끌기 이동, 오른쪽 끌기 회전, 휠 확대·축소.
    /// </summary>
    public sealed class CameraRig : MonoBehaviour
    {
        public Camera Cam;
        public Vector3 Target;
        public float Distance = 400f, Yaw = 38f, Pitch = 40f;
        public float MinDistance = 45f, MaxDistance = 700f;
        public Rect Limits = Rect.MinMaxRect(-300f, -250f, 450f, 330f);
        public bool InputEnabled = true;
        public bool Rotate90;
        /// <summary>화면 좌표가 UI 위인지 알려 주는 함수(UI 위에서 시작한 조작은 무시한다).</summary>
        public System.Func<Vector2, bool> OverUi;
        /// <summary>이 프레임에 다른 조작(전선 끌기)이 손가락을 쓰고 있으면 true.</summary>
        public bool Busy;
        public bool Dragged { get; private set; }

        Vector3 goalTarget; float goalDistance, goalYaw, goalPitch;
        float focusTime, focusDuration;
        Vector3 fromTarget; float fromDistance, fromYaw, fromPitch;
        bool dragging, rotating, startedOnUi;
        Vector2 lastPointer;
        float lastPinch, lastTwist;
        float dragTravel;

        void Awake()
        {
            EnhancedTouchSupport.Enable();
        }

        public void Snap(Vector3 target, float distance, float yaw, float pitch)
        {
            Target = goalTarget = target; Distance = goalDistance = distance; Yaw = goalYaw = yaw; Pitch = goalPitch = pitch;
            focusDuration = 0f;
            Apply();
        }

        /// <summary>지정한 곳으로 부드럽게 옮겨 간다.</summary>
        public void Focus(Vector3 target, float distance, float yaw, float pitch, float duration)
        {
            fromTarget = Target; fromDistance = Distance; fromYaw = Yaw; fromPitch = Pitch;
            goalTarget = target; goalDistance = distance; goalPitch = pitch;
            goalYaw = Yaw + Mathf.DeltaAngle(Yaw, yaw);
            focusTime = 0f; focusDuration = Mathf.Max(0.01f, duration);
        }

        public bool Focusing { get { return focusDuration > 0f; } }

        /// <summary>
        /// 주어진 지점들이 화면의 안전 영역(위·아래 UI 를 뺀 부분)에 모두 들어오도록 목표 지점과 거리를 구해 옮겨 간다.
        /// margins: 왼쪽, 오른쪽, 위, 아래 여백(화면 비율 0~1).
        /// </summary>
        public void Frame(System.Collections.Generic.IList<Vector3> points, float yaw, float pitch, Vector4 margins, float duration)
        {
            if (points == null || points.Count == 0) return;
            Quaternion rot = Quaternion.Euler(pitch, yaw, 0f);
            Quaternion inv = Quaternion.Inverse(rot);
            float tanV = Mathf.Tan(Cam.fieldOfView * 0.5f * Mathf.Deg2Rad);
            float tanH = tanV * Mathf.Max(0.2f, Cam.aspect);
            // 안전 영역의 중심과 반폭(정규화 좌표 -1~1)
            float cx = margins.x - margins.y, cy = margins.w - margins.z;
            float hx = Mathf.Max(0.1f, 1f - margins.x - margins.y), hy = Mathf.Max(0.1f, 1f - margins.z - margins.w);
            Vector3 right = rot * Vector3.right;
            Vector3 ahead = new Vector3(Mathf.Sin(yaw * Mathf.Deg2Rad), 0f, Mathf.Cos(yaw * Mathf.Deg2Rad));
            float sinP = Mathf.Max(0.2f, Mathf.Sin(pitch * Mathf.Deg2Rad));

            Vector3 target = Vector3.zero;
            foreach (Vector3 q in points) target += q;
            target /= points.Count; target.y = 0f;
            float distance = MinDistance;
            for (int pass = 0; pass < 6; pass++)
            {
                float minX = float.MaxValue, maxX = float.MinValue, minY = float.MaxValue, maxY = float.MinValue, need = MinDistance;
                foreach (Vector3 q in points)
                {
                    Vector3 c = inv * (q - target);
                    minX = Mathf.Min(minX, c.x); maxX = Mathf.Max(maxX, c.x);
                    minY = Mathf.Min(minY, c.y); maxY = Mathf.Max(maxY, c.y);
                }
                float midX = (minX + maxX) * 0.5f, midY = (minY + maxY) * 0.5f;
                foreach (Vector3 q in points)
                {
                    Vector3 c = inv * (q - target);
                    // 가까이 있는 점일수록 화면에서 크게 벌어지므로 점마다 필요한 거리를 따로 구한다
                    need = Mathf.Max(need, Mathf.Abs(c.x - midX) / (hx * tanH) - c.z);
                    need = Mathf.Max(need, Mathf.Abs(c.y - midY) / (hy * tanV) - c.z);
                }
                distance = need;
                // 묶음의 가운데가 안전 영역의 가운데에 오도록 목표 지점을 옮긴다
                target += right * (midX - cx * distance * tanH);
                target += ahead * ((midY - cy * distance * tanV) / sinP);
            }
            Focus(target, Mathf.Clamp(distance * 1.04f, MinDistance, MaxDistance), yaw, pitch, duration);
        }

        public bool GroundPoint(Vector2 screen, out Vector3 point)
        {
            Ray ray = Cam.ScreenPointToRay(screen);
            point = Vector3.zero;
            if (ray.direction.y > -0.001f) return false;
            float t = -ray.origin.y / ray.direction.y;
            point = ray.origin + ray.direction * t;
            return true;
        }

        void Update()
        {
            if (focusDuration > 0f)
            {
                focusTime += Time.unscaledDeltaTime;
                float k = Mathf.Clamp01(focusTime / focusDuration);
                k = k * k * (3f - 2f * k);
                Target = Vector3.Lerp(fromTarget, goalTarget, k);
                Distance = Mathf.Lerp(fromDistance, goalDistance, k);
                Yaw = Mathf.Lerp(fromYaw, goalYaw, k);
                Pitch = Mathf.Lerp(fromPitch, goalPitch, k);
                if (k >= 1f) focusDuration = 0f;
            }
            else
            {
                if (InputEnabled) ReadInput();
                float s = 1f - Mathf.Exp(-14f * Time.unscaledDeltaTime);
                Target = Vector3.Lerp(Target, goalTarget, s);
                Distance = Mathf.Lerp(Distance, goalDistance, s);
                Yaw = Mathf.LerpAngle(Yaw, goalYaw, s);
                Pitch = Mathf.Lerp(Pitch, goalPitch, s);
            }
            Apply();
        }

        void ReadInput()
        {
            var touches = Touch.activeTouches;
            if (touches.Count >= 2)
            {
                Vector2 a = touches[0].screenPosition, b = touches[1].screenPosition;
                float pinch = Vector2.Distance(a, b);
                float twist = Mathf.Atan2(b.y - a.y, b.x - a.x) * Mathf.Rad2Deg;
                if (rotating && lastPinch > 1f)
                {
                    goalDistance = Mathf.Clamp(goalDistance * (lastPinch / Mathf.Max(1f, pinch)), MinDistance, MaxDistance);
                    if (!Rotate90) goalYaw += Mathf.DeltaAngle(lastTwist, twist);
                }
                rotating = true; dragging = false;
                lastPinch = pinch; lastTwist = twist;
                return;
            }
            if (rotating && Rotate90) goalYaw = Mathf.Round(goalYaw / 90f) * 90f + 45f - 7f;
            rotating = false;

            bool down = false, held = false;
            Vector2 pos = Vector2.zero;
            if (touches.Count == 1)
            {
                pos = touches[0].screenPosition;
                down = touches[0].phase == UnityEngine.InputSystem.TouchPhase.Began;
                held = true;
            }
            else if (Mouse.current != null)
            {
                pos = Mouse.current.position.ReadValue();
                down = Mouse.current.leftButton.wasPressedThisFrame;
                held = Mouse.current.leftButton.isPressed;
                float scroll = Mouse.current.scroll.ReadValue().y;
                if (Mathf.Abs(scroll) > 0.01f && (OverUi == null || !OverUi(pos)))
                    goalDistance = Mathf.Clamp(goalDistance * (scroll > 0 ? 0.88f : 1.14f), MinDistance, MaxDistance);
                if (Mouse.current.rightButton.isPressed)
                {
                    Vector2 d = Mouse.current.delta.ReadValue();
                    goalYaw += d.x * 0.25f;
                    goalPitch = Mathf.Clamp(goalPitch - d.y * 0.15f, 24f, 70f);
                }
            }

            if (down)
            {
                startedOnUi = OverUi != null && OverUi(pos);
                dragging = !startedOnUi;
                lastPointer = pos;
                dragTravel = 0f;
                Dragged = false;
            }
            if (!held) { dragging = false; return; }
            if (!dragging || Busy) { lastPointer = pos; return; }

            Vector3 w0, w1;
            if (GroundPoint(lastPointer, out w0) && GroundPoint(pos, out w1))
            {
                Vector3 move = w0 - w1;
                goalTarget += new Vector3(move.x, 0f, move.z);
                goalTarget.x = Mathf.Clamp(goalTarget.x, Limits.xMin, Limits.xMax);
                goalTarget.z = Mathf.Clamp(goalTarget.z, Limits.yMin, Limits.yMax);
                Target = goalTarget;
            }
            dragTravel += (pos - lastPointer).magnitude;
            if (dragTravel > 12f) Dragged = true;
            lastPointer = pos;
        }

        void Apply()
        {
            if (Cam == null) return;
            Quaternion rot = Quaternion.Euler(Pitch, Yaw, 0f);
            Cam.transform.position = Target - rot * Vector3.forward * Distance;
            Cam.transform.rotation = rot;
            Cam.nearClipPlane = Mathf.Max(1f, Distance * 0.05f);
            Cam.farClipPlane = Distance + 1600f;
        }
    }
}
