#!/bin/bash

if ! [ -d ./log/ ]; then
	mkdir log
fi

java -Xmx32m -cp ./libs/*:l2jserver.jar net.sf.l2j.cms.CMSApi
