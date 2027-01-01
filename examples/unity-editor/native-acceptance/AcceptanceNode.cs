// SPDX-License-Identifier: MIT
using UnityEngine;

namespace SimContext.NativeAcceptance
{
    // Data only; no runtime behaviour or lifecycle callbacks.
    public sealed class AcceptanceNode : ScriptableObject
    {
        public AcceptanceNode next;
    }
}
