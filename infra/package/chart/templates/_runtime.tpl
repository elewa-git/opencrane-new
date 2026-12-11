{{- define "opencrane.runtimeEnvironment" -}}
{{- /* Override old defaults without replacing credentials in the installed Secret. */ -}}
{{- range $name, $value := .Values.runtimeSettings }}
- name: {{ $name | quote }}
  value: {{ $value | quote }}
{{- end }}
{{- end }}
