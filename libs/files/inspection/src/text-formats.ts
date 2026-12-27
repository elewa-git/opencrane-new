/** @file Check uploads that are plain text or SVG drawings. */
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { AttachmentMime } from '@opencrane/events-files/delivery';
import { DocumentRefusal } from '@opencrane/events-files/names';
import { InspectionMessage, InspectionRefusal } from './inspection-refusal.ts';
import { xmlObjectSchema } from './office-relationships.ts';

const svgMime = 'image/svg+xml';

/** Require an SVG root and refuse declarations that can refer to external data. */
export function inspectSvg(bytes: Buffer): string
{
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  // Reject declarations that could make XML depend on other files or entities.
  if (/<!DOCTYPE|<!ENTITY/iu.test(text) || XMLValidator.validate(text) !== true) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.UnsupportedFormat);
  }
  const parser = new XMLParser();
  const document = xmlObjectSchema.safeParse(parser.parse(text));
  if (!document.success || !('svg' in document.data)) {
    throw new InspectionRefusal(DocumentRefusal.ContentMismatch, InspectionMessage.UnsupportedFormat);
  }
  return svgMime;
}

/** Scan one character at a time so a full-size report fits in the inspection worker. */
function hasControlCharacter(text: string): boolean
{
  for (const character of text) {
    if (character.charCodeAt(0) < 32 && !'\t\n\r'.includes(character))
      return true;
  }
  return false;
}

/** Reject binary content presented as a plain text upload. */
export function inspectPlainText(bytes: Buffer): string
{
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const hasControlCharacters = hasControlCharacter(text);
  const hasActiveContent = /^\s*(?:#!|<svg|<!doctype html|<html)/iu.test(text);
  if (hasControlCharacters || hasActiveContent) {
    throw new InspectionRefusal(DocumentRefusal.ContentMismatch, InspectionMessage.UnsupportedFormat);
  }
  return AttachmentMime.PlainText;
}
