using UnityEngine;

namespace Blackout.City
{
    /// <summary>가져온 모델에 붙는 정보: 부착점(전선이 걸리는 곳 등), 따로 움직이는 부품, 데이터.</summary>
    public sealed class BoModel : MonoBehaviour
    {
        public string Category;
        public string MetaJson;
        public string[] AnchorNames = new string[0];
        public Vector3[] AnchorPoints = new Vector3[0];
        public string[] PartNames = new string[0];
        public Transform[] PartRoots = new Transform[0];

        /// <summary>부착점의 월드 좌표. 없으면 fallbackHeight 높이의 모델 원점.</summary>
        public Vector3 Anchor(string anchorName, float fallbackHeight = 0f)
        {
            for (int i = 0; i < AnchorNames.Length; i++)
                if (AnchorNames[i] == anchorName) return transform.TransformPoint(AnchorPoints[i]);
            return transform.TransformPoint(new Vector3(0f, fallbackHeight, 0f));
        }

        public bool HasAnchor(string anchorName)
        {
            for (int i = 0; i < AnchorNames.Length; i++) if (AnchorNames[i] == anchorName) return true;
            return false;
        }

        public Transform Part(string partName)
        {
            for (int i = 0; i < PartNames.Length; i++) if (PartNames[i] == partName) return PartRoots[i];
            return null;
        }
    }
}
