using UnityEngine;

public class Movement : MonoBehaviour
{
    [SerializeField] private float walkSpeed = 4f;

    public float ReadWalkSpeed()
    {
        return walkSpeed;
    }
}
