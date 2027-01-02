{{- define "opencrane.runtimeEnvironment" -}}
{{- /* A previous release put the Approver URL in both Helm values and the runtime
Secret. Override the inherited address without editing the Secret needed for rollback. */ -}}
{{- $shared := omit (.Values.runtimeSettings | default dict) "MODEL_DECISION_URL" -}}
{{- if .Release.IsUpgrade }}
- name: MODEL_DECISION_URL
  value: ""
{{- end }}
{{- range $name, $value := $shared }}
- name: {{ $name | quote }}
  value: {{ $value | quote }}
{{- end }}
{{- end }}

{{- /* The two containers share Pod loopback. Keep command traffic off the Service. */ -}}
{{- define "opencrane.commandPort" -}}43008{{- end -}}

{{- /* Use the same internal port for the Budget listener, route and dispatcher. */ -}}
{{- define "opencrane.budgetSettlementPort" -}}43005{{- end -}}

{{- /* Only the dispatcher may ask Agent Gateway to prepare a saved night. */ -}}
{{- define "opencrane.maintenancePort" -}}43007{{- end -}}

{{- /* Keep the TLS endpoint and its two persistent Secrets private to this installation. */ -}}
{{- define "opencrane.keyCheckPort" -}}43009{{- end -}}
{{- define "opencrane.keyCheckSuffix" -}}
{{- with .Values.keyCheckRevision -}}{{ printf "-%s" . }}{{- end -}}
{{- end -}}
{{- define "opencrane.keyCheckClient" -}}
gateway-key-check-server{{ include "opencrane.keyCheckSuffix" . }}
{{- end -}}
{{- define "opencrane.keyCheckListener" -}}
gateway-key-check-agent-gateway{{ include "opencrane.keyCheckSuffix" . }}
{{- end -}}

{{- define "opencrane.keyCheckFiles" -}}
- { name: GATEWAY_KEY_CHECK_CA_FILE, value: /run/gateway-key-check/ca.crt }
- { name: GATEWAY_KEY_CHECK_CERT_FILE, value: /run/gateway-key-check/tls.crt }
- { name: GATEWAY_KEY_CHECK_KEY_FILE, value: /run/gateway-key-check/tls.key }
{{- end -}}

{{- define "opencrane.keyCheckVolume" -}}
- name: {{ . }}
  secret:
    secretName: {{ . }}
    defaultMode: 288
    items:
      - { key: ca.crt, path: ca.crt }
      - { key: tls.crt, path: tls.crt }
      - { key: tls.key, path: tls.key }
{{- end -}}

{{- /* Both permission services wait for the bootstrap receipt without mounting any other keys. */ -}}
{{- define "opencrane.waitForBinding" -}}
- name: wait-for-binding
  image: {{ .Values.images.server | quote }}
  command: [sh, -c, 'until [ "$(cat /run/opencrane/OWNER_BOOTSTRAP_READY)" = ready ]; do sleep 2; done']
  securityContext:
    allowPrivilegeEscalation: false
    readOnlyRootFilesystem: true
    capabilities: { drop: [ALL] }
  volumeMounts:
    - { name: binding, mountPath: /run/opencrane, readOnly: true }
  resources:
    requests: { cpu: 10m, memory: 32Mi }
    limits: { cpu: 50m, memory: 64Mi }
{{- end -}}

{{- define "opencrane.bindingReady" -}}
- name: binding
  secret:
    secretName: {{ . | quote }}
    defaultMode: 0440
    items:
      - { key: OWNER_BOOTSTRAP_READY, path: OWNER_BOOTSTRAP_READY }
{{- end -}}

{{- /* Gateway sends only the saved reference to the installation's permission service. */ -}}
{{- define "opencrane.approvalPort" -}}43010{{- end -}}
{{- define "opencrane.approvalSuffix" -}}
{{- with .Values.personalApprovalRevision -}}{{ printf "-%s" . }}{{- end -}}
{{- end -}}
{{- define "opencrane.approvalClient" -}}
personal-key-approval-agent-gateway{{ include "opencrane.approvalSuffix" . }}
{{- end -}}
{{- define "opencrane.approvalListener" -}}
personal-key-approval-approver{{ include "opencrane.approvalSuffix" . }}
{{- end -}}

{{- define "opencrane.approvalEnvironment" -}}
- { name: PERSONAL_APPROVAL_PORT, value: {{ include "opencrane.approvalPort" . | quote }} }
- name: PERSONAL_APPROVAL_NAMESPACE
  valueFrom:
    fieldRef: { fieldPath: metadata.namespace }
- { name: PERSONAL_APPROVAL_CA_FILE, value: /run/personal-approval/ca.crt }
- { name: PERSONAL_APPROVAL_CERT_FILE, value: /run/personal-approval/tls.crt }
- { name: PERSONAL_APPROVAL_KEY_FILE, value: /run/personal-approval/tls.key }
{{- end -}}
